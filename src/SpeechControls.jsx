import { useEffect, useState } from 'react';
import { chooseVoice, voicesForLanguage } from './lib/speechVoices';
import './SpeechControls.css';

const RATES = [0.75, 0.9, 1, 1.1, 1.25];

export default function SpeechControls({ text, label = 'Selected text', language = 'en-US', onStart, compact = false }) {
  const [voices, setVoices] = useState([]);
  const [voiceURI, setVoiceURI] = useState('');
  const [rate, setRate] = useState(0.9);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState('');
  const availableVoices = voicesForLanguage(voices, language);
  const selectedVoice = chooseVoice(voices, voiceURI, language);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.speechSynthesis) return undefined;
    const synthesis = window.speechSynthesis;
    const refreshVoices = () => setVoices(synthesis.getVoices());
    refreshVoices();
    synthesis.addEventListener?.('voiceschanged', refreshVoices);
    return () => {
      synthesis.removeEventListener?.('voiceschanged', refreshVoices);
      synthesis.cancel();
    };
  }, []);

  useEffect(() => {
    if (typeof window !== 'undefined') window.speechSynthesis?.cancel();
    setStatus('idle');
  }, [text]);

  const stop = () => {
    window.speechSynthesis?.cancel();
    setStatus('idle');
  };

  const toggle = () => {
    if (status === 'paused') {
      window.speechSynthesis.resume();
      setStatus('speaking');
      return;
    }
    if (status === 'speaking' || status === 'starting') {
      window.speechSynthesis.pause();
      setStatus('paused');
      return;
    }
    if (!window.speechSynthesis || typeof SpeechSynthesisUtterance === 'undefined') {
      setError('Speech playback is not supported in this browser.');
      return;
    }
    const content = text?.trim();
    if (!content) {
      setError('There is no text available to read aloud.');
      return;
    }
    setError('');
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(content);
    utterance.lang = selectedVoice?.lang || language;
    utterance.rate = rate;
    if (selectedVoice) utterance.voice = selectedVoice;
    utterance.onstart = () => setStatus('speaking');
    utterance.onend = () => setStatus('idle');
    utterance.onerror = (event) => {
      setStatus('idle');
      if (event.error !== 'canceled' && event.error !== 'interrupted') {
        setError('Speech could not be played. Try another voice or check browser audio settings.');
      }
    };
    onStart?.();
    setStatus('starting');
    window.speechSynthesis.speak(utterance);
  };

  const statusText = status === 'starting' ? 'Preparing speech…'
    : status === 'speaking' ? 'Reading aloud'
      : status === 'paused' ? 'Paused' : '';

  return (
    <div className={`speech-controls${compact ? ' compact' : ''}`} aria-label={`Read aloud: ${label}`} aria-busy={status === 'starting' || status === 'speaking'}>
      <div className="speech-controls-buttons">
        <button type="button" className="speech-play" onClick={toggle} disabled={!text?.trim()} aria-label={status === 'speaking' || status === 'starting' ? `Pause ${label}` : status === 'paused' ? `Resume ${label}` : `Read ${label} aloud`}>
          {status === 'speaking' || status === 'starting' ? 'Pause' : status === 'paused' ? 'Resume' : 'Listen'}
        </button>
        <button type="button" onClick={stop} disabled={status === 'idle'} aria-label={`Stop reading ${label}`}>Stop</button>
        <span className="speech-status" role="status">{statusText}</span>
      </div>
      <label className="speech-setting">Speed
        <select value={rate} onChange={(event) => setRate(Number(event.target.value))} aria-label={`Speech speed for ${label}`}>
          {RATES.map((value) => <option key={value} value={value}>{value}×</option>)}
        </select>
      </label>
      <label className="speech-setting">Voice
        <select value={selectedVoice?.voiceURI || ''} onChange={(event) => setVoiceURI(event.target.value)} aria-label={`Speech voice for ${label}`}>
          <option value="">Device default</option>
          {availableVoices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} ({voice.lang})</option>)}
        </select>
      </label>
      {error && <p className="speech-error" role="alert">{error}</p>}
    </div>
  );
}
