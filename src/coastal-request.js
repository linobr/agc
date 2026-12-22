import { normalizeRequest } from './prompt-language.js';
import { validPrompt } from './prompt-plan.mjs';
import { validatePresentation, coastSettings } from './scan-cleanup.js';

// Match a whole setting, never a keyword inside a mission or an object list.
// Leave the ordinary Daylight and Night commands to the shared lighting tool.
function setting(input) {
  const value = input
    .replace(/^(?:on the island|auf der insel),? /, '')
    .replace(/ (?:on the island|over the island|auf der insel|über der insel)$/, '')
    .replace(/^schalte? (.+) ein$/, '$1')
    .replace(/^(?:(?:set|change|switch) (?:the )?island to|switch to|enable|turn on|use|make (?:it|the island)|stelle? die insel auf|aktiviere?|mache? (?:es|die insel)) /, '')
    .replace(/ (?:aktivieren|einschalten)$/, '');
  const time = value.replace(/^(?:(?:set|change) (?:the )?(?:time|time of day|lighting) to|stelle? die tageszeit auf) /, '');
  if (/^(?:sunset|dusk|sonnenuntergang|abendrot)$/.test(time))
    return ['coastTime', 'sunset', 'Set the time to sunset.'];
  if (/^(?:(?:a |the )?day(?: and | & |[-/ ])night cycle|(?:den )?tag(?: und |[-/ ])nacht[- ]?zyklus)$/.test(time))
    return ['coastTime', 'cycle', 'Run a two-minute day and night cycle.'];
  if (/^(?:follow lighting|der beleuchtung folgen)$/.test(time))
    return ['coastTime', 'fixed', 'Use the current lighting for the time of day.'];

  const weather = value.replace(/^(?:(?:set|change) (?:the )?(?:island )?weather to|add|stelle? das wetter auf) /, '');
  if (/^(?:rain|rainy|regen|regnerisch|lass es regnen|es regnen lassen)$/.test(weather))
    return ['coastWeather', 'rain', 'Turn on rain.'];
  if (/^(?:(?:sea )?(?:mist|fog)|misty|foggy|(?:see|küsten)?nebel|neblig)$/.test(weather))
    return ['coastWeather', 'mist', 'Turn on sea mist.'];
  if (/^(?:clear (?:sky|skies|weather)|klarer himmel|klares wetter)$/.test(weather) ||
      /^(?:(?:set|change) (?:the )?(?:island )?weather to clear|stelle? das wetter auf klar)$/.test(value))
    return ['coastWeather', 'clear', 'Clear rain and sea mist.'];
}

export function coastalPreview(text, settings) {
  if (!validPrompt(text) || /[\p{Cc}\p{Cf}]/u.test(text)) return;
  const request = text.trim().replace(/^(?:bitte,? )?k(?:ö|oe)nntest du /i, 'kannst du ');
  if (request.includes('?') && !/^(?:(?:please|bitte),? )?(?:(?:can|could|would|will) you|kannst du) /i.test(request)) return;
  const edit = setting(normalizeRequest(request));
  if (!edit) return;
  const [field, value, action] = edit;
  // Respect a deliberate opt-out. Store the requested preference without
  // silently switching the project's lighting or changing the other effect.
  const change = field==='coastWeather' ? coastSettings(value) : { [field]:value };
  const presentation = validatePresentation({ ...settings, ...change });
  const off = presentation.lighting === 'original' || presentation.lighting === 'neutral';
  const hint = off ? ' Choose Studio or Moonlight to see the effect.' : '';
  return { presentation, summary: action + hint +
    ' Only visible on supported islands with a bridge in Walk Test, Game Test and exported games.' };
}

// Appearance only. Ground rules, transforms and hand-painted colours are
// outside this vocabulary. Absence of a word leaves that property alone.
export function coastPreferences(input) {
  const p={};
  if (/\b(?:without|no|disable|turn off|ohne|kein\w*) (?:the |den )?(?:glow|lichtschein|leuchteffekt)\b|\bglow (?:off|aus)\b/.test(input)) p.coastGlow='off';
  else if (/\b(?:enable|with|mit|aktivier\w*) (?:the |den )?glow\b|\bglow (?:on|an)\b/.test(input)) p.coastGlow='on';
  if (/\b(?:less|fewer|no|weniger|ohne) (?:deko\w*|details?|decora\w*|clutter)\b/.test(input)) p.coastDetail='sparse';
  else if (/\b(?:more|full|mehr|volle) (?:deko\w*|details?|decora\w*)\b/.test(input)) p.coastDetail='full';
  if (/\b(?:licht|light(?:ing)?|illumination)\b.{0,18}\bwarmer\b|\bwarmer\w* (?:licht|light(?:ing)?)\b/.test(input)) p.coastTint='warm';
  if (/\b(?:windy|windig\w*|wind|breez\w*|brise)\b/.test(input))
    p.coastWind=/\b(?:westward|nach westen|to the left|nach links|from the east)\b/.test(input)?'west':'east';
  if (/\b(?:windstill\w*|no wind|ohne wind)\b/.test(input)) p.coastWind='calm';
  return p;
}

export function styleEdit(text) {
  const input=text.normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().trim();
  if (/\b(?:add|place|build|delete|remove|setze|entferne|fuge|baue|erstelle|collect|sammle)\b/.test(input)) return;
  const patch=coastPreferences(input);
  const edge=/\b(?:edge|rim|kante|rand)\b.{0,25}\b(?:bright|lit|hell|sichtbar|visible)\b/.test(input);
  if (!edge && !Object.keys(patch).length && !/\b(?:coastal details|kustendetails)\b/.test(input)) return;
  if (/\b(?:night|nacht|moonlight)\b/.test(input)) Object.assign(patch,{lighting:'moonlight',background:'dark',coastTime:'fixed'});
  if (/\b(?:day|daylight|tagsuber|tag)\b/.test(input)) Object.assign(patch,{lighting:'studio',background:'light',coastTime:'fixed'});
  if (/\b(?:coastal details|kustendetails)\b/.test(input)) patch.coastStyle='tidal';
  return patch;
}
