import { expect } from '@playwright/test';

// Keep lines shorter than the narrowest textarea so the caret row is known
// independently of the application's handling of soft wraps.
export const ideaLines = [
  'Make a forest trail.', 'A quiet valley at noon.', 'Soft grass on both sides.',
  'Blue hills in the distance.', 'Let me explore on foot.', 'A clear path ahead.',
  'Give the trail daylight.', 'Keep the path open.', 'A calm place to explore.',
  'Show my progress.', 'Find two crystals.', 'Follow the trail ahead.',
  'Keep the exit in sight.', 'I want a simple goal.', 'Leave space to walk.',
  'A bright green forest.', 'Stay on the same trail.', 'A clearing at the end.',
  'The exit should be locked.', 'Unlock it with the gems.', 'Reach the gate. END-PINE',
];

// Like a keyboard that obscures part of the layout viewport. No native IME.
export async function keyboardView(page, height, offsetTop=0) {
  await page.evaluate(async values => {
    for (const [key,value] of Object.entries(values)) {
      if (values.height) Object.defineProperty(visualViewport,key,{configurable:true,value});
      else delete visualViewport[key];
    }
    visualViewport.dispatchEvent(new Event('resize'));
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },{height,offsetTop});
}

export async function reachable(button) {
  await expect(button).toBeEnabled();
  await expect.poll(()=>button.evaluate(el=>{
    const r=el.getBoundingClientRect(), v=visualViewport;
    return r.top>=v.offsetTop && r.bottom<=v.offsetTop+v.height && r.left>=0 &&
      r.right<=v.width && el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }), {message:'Visible and tappable before any automatic scrolling by the driver'}).toBe(true);
}

export async function rotateDraft(page,info,field,send,lines,word,replacement) {
  const draft=lines.join('\n'), edited=draft.replace(word,replacement);
  const start=draft.indexOf(word), end=start+replacement.length;
  const check=async (tag,value,position)=>{
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
    await expect(field).toBeFocused();
    await expect(field).toHaveValue(value);
    const geometry=await field.evaluate(el=>{
      const style=getComputedStyle(el), v=visualViewport, line=parseFloat(style.lineHeight);
      const i=el.value.slice(0,el.selectionEnd).split('\n').length-1;
      const top=i*line-el.scrollTop, rect=el.closest('.chat-composer').getBoundingClientRect();
      return {selection:[el.selectionStart,el.selectionEnd],top,bottom:top+line,height:el.clientHeight,
        lines:Math.round(el.scrollHeight/line),composer:[rect.top,rect.bottom],visible:[v.offsetTop,v.offsetTop+v.height],
        overflow:document.documentElement.scrollWidth-innerWidth};
    });
    await info.attach(tag,{body:JSON.stringify(geometry),contentType:'application/json'});
    expect(geometry.selection).toEqual([position,position]);
    expect(geometry.overflow).toBe(0);
    expect(geometry.lines).toBe(lines.length);
    expect(geometry.top).toBeGreaterThanOrEqual(-2);
    expect(geometry.bottom).toBeLessThanOrEqual(geometry.height+2);
    expect(geometry.composer[0]).toBeGreaterThanOrEqual(geometry.visible[0]);
    expect(geometry.composer[1]).toBeLessThanOrEqual(geometry.visible[1]);
    await reachable(field);
    await reachable(send);
    if (id==='gamePrompt') {
      const label=page.locator('#promptLimits');
      expect(await label.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)===el;
      })).toBe(true);
    }
    await page.screenshot({path:info.outputPath(tag+'.png'),clip:{x:0,y:geometry.visible[0],
      width:page.viewportSize().width,height:geometry.visible[1]-geometry.visible[0]}});
  };
  await field.tap();
  await keyboardView(page,302);
  await page.keyboard.insertText(draft);
  const id=await field.getAttribute('id');
  await check(id+'-end',draft,draft.length);
  // Reproduce manually scrolling to the middle and selecting a word in the
  // last visible line. After this, only the editor/browser may scroll.
  await field.evaluate((el,[a,b])=>{
    const row=el.value.slice(0,a).split('\n').length-1;
    el.setSelectionRange(a,b);
    el.scrollTop=Math.round((row-4)*parseFloat(getComputedStyle(el).lineHeight));
  },[start,start+word.length]);
  await page.keyboard.insertText(replacement);
  await check(id+'-edit',edited,end);
  await page.setViewportSize({width:667,height:375});
  await keyboardView(page,148,18);
  await check(id+'-wide',edited,end);
  await keyboardView(page,0);
  await check(id+'-closed',edited,end);
  await expect(page.locator('.shell')).not.toHaveAttribute('style',/keyboard-space|prompt-height/);
  return edited;
}
