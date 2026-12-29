// Voice search for the search bars (phone, Android TV, web): the device's own speech recogniser via
// expo-speech-recognition (Android's SpeechRecognizer - Google's on phones and Google TV; the Web
// Speech API in Chrome/Edge/Safari). Words come through as you speak (interim results), so the
// search updates live; it stops on its own when you stop talking. On the web, browsers only allow
// the microphone on https (or localhost), so the mic is hidden on a plain-http address.
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { alert } from './alert';

function supported(): boolean {
  try {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && !window.isSecureContext) return false;
    return ExpoSpeechRecognitionModule.isRecognitionAvailable();
  } catch {
    return false;
  }
}

export function useVoiceSearch(onText: (text: string, final: boolean) => void) {
  const [available] = useState(supported);
  const [listening, setListening] = useState(false);
  const active = useRef(false); // only react to sessions this search bar started
  const cb = useRef(onText);
  cb.current = onText;

  useSpeechRecognitionEvent('start', () => active.current && setListening(true));
  useSpeechRecognitionEvent('end', () => {
    if (!active.current) return;
    active.current = false;
    setListening(false);
  });
  useSpeechRecognitionEvent('result', (e) => {
    if (!active.current) return;
    const text = e.results[0]?.transcript?.trim();
    if (text) cb.current(text, e.isFinal);
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (!active.current) return;
    active.current = false;
    setListening(false);
    if (e.error === 'no-speech' || e.error === 'speech-timeout' || e.error === 'aborted') return;
    alert('Voice search', e.error === 'not-allowed' ? 'WalkerFlix needs microphone access for voice search.' : `Couldn’t hear that (${e.message || e.error}).`);
  });
  useEffect(
    () => () => {
      if (active.current) ExpoSpeechRecognitionModule.abort();
    },
    []
  );

  const start = async () => {
    if (listening) {
      ExpoSpeechRecognitionModule.stop();
      return;
    }
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) {
      alert('Voice search', 'WalkerFlix needs microphone access for voice search. You can allow it in your device settings.');
      return;
    }
    active.current = true;
    setListening(true);
    ExpoSpeechRecognitionModule.start({ lang: 'en-US', interimResults: true, continuous: false, maxAlternatives: 1 });
  };
  return { available, listening, start };
}
