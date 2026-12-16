import { createHash } from 'node:crypto';

// The Emscripten wrapper bundled in Three.js r180 creates its two kinds of
// bindings with the Function constructor. Replace just those factories at
// build time with closures, never allowing unsafe-eval in the app or player.
// Remove this adapter once Three ships a DYNAMIC_EXECUTION=0 build.
// The wrapper hash pins the exact calling convention and replacement bounds.
export function staticBasis(bytes) {
  if (createHash('sha256').update(bytes).digest('hex') !==
      '8478b5b6d6b74e7d3082b89f6417321d8d1dc0307f2b30d4484bb11b441696a1')
    throw Error('Review the new Basis bindings before shipping a different decoder.');
  const source = bytes.toString('utf8');
  const replace = (text, start, end, binding) => {
    const from = text.indexOf(start), to = text.indexOf(end, from);
    if (from < 0 || to < from) throw Error('Incompatible Basis wrapper');
    return text.slice(0, from) + binding + text.slice(to);
  };
  const bound = replace(source, 'function newFunc(', 'var __embind_register_class_constructor=', `
/* AGC: static bindings for the synchronous Basis transcoder. */
function craftInvokerFunction(name, types, owner, invoke, target, asyncCall) {
  if (asyncCall || types.length < 2) throwBindingError('Unexpected transcoder binding');
  const method = types[1] !== null && owner !== null;
  const stack = usesDestructorStack(types);
  return createNamedFunction(name, function(...args) {
    if (args.length !== types.length - 2) throwBindingError('Invalid arguments for ' + name);
    const cleanup = stack ? [] : null;
    const first = method ? 1 : 2;
    const wire = [];
    try {
      for (let i = first; i < types.length; i++)
        wire.push(types[i].toWireType(cleanup, i === 1 ? this : args[i - 2]));
      const result = invoke(target, ...wire);
      if (types[0].name !== 'void') return types[0].fromWireType(result);
    } finally {
      if (stack) runDestructors(cleanup);
      else for (let i = 0; i < wire.length; i++) {
        const dispose = types[first + i].destructorFunction;
        if (dispose) dispose(wire[i]);
      }
    }
  });
}
`);
  const code = replace(bound, 'var __emval_get_method_caller=', 'var __emval_get_module_property=', `
var __emval_get_method_caller = (count, pointer, kind) => {
  const [resultType, ...types] = emval_lookupTypes(count, pointer);
  return emval_addMethodCaller(function(obj, fn, destructors, at) {
    const args = types.map(type => {
      const value = type.readValueFromPointer(at);
      at += type.argPackAdvance;
      return value;
    });
    const result = kind === 1 ? Reflect.construct(fn, args) :
      kind === 0 ? fn.apply(obj, args) : fn.call(...args);
    if (!resultType.isVoid) return emval_returnValue(resultType, destructors, result);
  });
};
`);
  return Buffer.from(code);
}
