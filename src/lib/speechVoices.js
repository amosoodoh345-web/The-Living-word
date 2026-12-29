export function voicesForLanguage(voices, language = 'en-US') {
  const prefix = String(language).split('-')[0].toLowerCase();
  return voices.filter((voice) => String(voice.lang).split('-')[0].toLowerCase() === prefix);
}

export function chooseVoice(voices, preferredURI = '', language = 'en-US') {
  const available = voicesForLanguage(voices, language);
  return available.find((voice) => voice.voiceURI === preferredURI)
    || available.find((voice) => voice.default)
    || available[0]
    || null;
}
