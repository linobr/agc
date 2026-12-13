// Translate common English phrasings into the existing edit grammar. Keep the
// complete subject so the same parser checks labels, ordinals and ambiguity.
export function normalizeEnemyEdit(text) {
  const request = text
    .replace(/\benemy #([1-9]\d*)\b/g, 'enemy $1')
    .replace(/^get rid of /, 'remove ')
    .replace(/^(?:increase|raise) (?:the )?speed of /, 'speed up ')
    .replace(/^(?:decrease|reduce|lower) (?:the )?speed of /, 'slow down ')
    .replace(/^speed (.+) up$/, 'speed up $1')
    .replace(/^slow (.+) down$/, 'slow down $1');

  const edit = request.match(/^(make|let|have|turn|change|set|switch) (.+)$/);
  if (!edit) return request;
  const [, verb, body] = edit;
  const subject = /^(?:change|set|switch)$/.test(verb)
    ? body.replace(/^(?:the )?behaviou?r of /, '') : body;
  // Restrict rewriting to an enemy subject. Leave "make a game with a
  // guard" and relative clauses in creation prompts untouched.
  const parts = subject.match(/^((?:only )?(?:(?:all|every) )?(?:the )?(?:\w+ )??(?:enemy(?: \d+)?|enemies|guards?|patrols?|chasers?|pursuers?|sentr(?:y|ies))) (.+)$/);
  if (!parts) return request;
  const [, target, change] = parts;
  if (/^(?:guard me|(?:to|into) the (?:guard|patrol|chaser))\b/.test(change))
    throw new Error('A guard stays in place. Try “Make the first enemy stand still” or select a position in Gameplay.');

  const role = change.match(/^((?:into|to) (?:a )?|a )(?:(slow|fast) )?(chasers?|pursuers?|guards?|patrols?|chase)(?: mode)?$/);
  if (role && (verb === 'make' || role[1] !== 'a ' && /^(?:turn|change|set|switch)$/.test(verb))) {
    const [, , pace, name] = role;
    const action = /^(?:chase|pursuer)/.test(name) ? 'chase' : name.replace(/s$/, '');
    return 'set ' + target + ' ' + action + (pace ? ' ' + pace : '');
  }
  if (verb === 'turn') return request;

  const action = change
    .replace(/\b(chase|follow|pursue) the player(?= (?:slowly|quickly|faster|slower|fast|slow)$|$)/, '$1 me')
    .replace(/^run (faster|slower)$/, 'move $1')
    .replace(/^(?:stand (?:still|guard)|stay (?:still|stationary)|remain stationary)$/, 'guard');
  if (subject !== body && !/^to (?:chase|follow|pursue) me$/.test(action)) return request;
  return verb === 'have' || action !== change || subject !== body ? 'set ' + target + ' ' + action : request;
}
