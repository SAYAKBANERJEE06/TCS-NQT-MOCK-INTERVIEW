import { useCallback, useEffect, useRef, useState } from 'react';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}
interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}
interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useVoiceEngine() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [speakingPersonaId, setSpeakingPersonaId] = useState<string | null>(null);
  const [isLoadingAudio, setIsLoadingAudio] = useState(false);
  const [ttsError, setTtsError] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [speechRate, setSpeechRate] = useState<number>(1.0);
  const [outputLevel, setOutputLevel] = useState<number>(0);

  const [isListening, setIsListening] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [micPermission, setMicPermission] = useState<'prompt' | 'granted' | 'denied'>('prompt');
  const [micError, setMicError] = useState<string | null>(null);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [interimText, setInterimText] = useState<string>('');

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const outputRafRef = useRef<number | null>(null);
  const lastAudioRef = useRef<{ text: string; personaId: string; base64?: string; mimeType?: string } | null>(null);

  const micStreamRef = useRef<MediaStream | null>(null);
  const micRafRef = useRef<number | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const finalSpeechRef = useRef<string>('');
  const speakTokenRef = useRef<number>(0);

  const stopOutputMonitor = useCallback(() => {
    if (outputRafRef.current !== null) {
      cancelAnimationFrame(outputRafRef.current);
      outputRafRef.current = null;
    }
    setOutputLevel(0);
  }, []);

  const stopSpeaking = useCallback(() => {
    speakTokenRef.current += 1;
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.src = '';
      } catch {
        // Ignore
      }
      audioElRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
    }
    stopOutputMonitor();
    setIsSpeaking(false);
    setSpeakingPersonaId(null);
    setIsLoadingAudio(false);
  }, [stopOutputMonitor]);

  const playBase64Audio = useCallback(
    async (base64: string, mimeType: string, personaId: string, token: number): Promise<void> => {
      return new Promise((resolve) => {
        if (token !== speakTokenRef.current) {
          resolve();
          return;
        }

        const audio = new Audio(`data:${mimeType};base64,${base64}`);
        audio.playbackRate = speechRate;
        audioElRef.current = audio;

        let analyser: AnalyserNode | null = null;
        let dataArray: Uint8Array<ArrayBuffer> | null = null;

        try {
          const AudioCtx =
            window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
            audioCtxRef.current = new AudioCtx();
          }
          const ctx = audioCtxRef.current;
          if (ctx.state === 'suspended') {
            void ctx.resume();
          }
          const src = ctx.createMediaElementSource(audio);
          analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          src.connect(analyser);
          analyser.connect(ctx.destination);
          dataArray = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        } catch {
          analyser = null;
        }

        const tick = () => {
          if (!audioElRef.current || audio.paused || audio.ended || token !== speakTokenRef.current) {
            setOutputLevel(0);
            return;
          }
          if (analyser && dataArray) {
            analyser.getByteFrequencyData(dataArray);
            let sum = 0;
            for (let i = 0; i < dataArray.length; i++) sum += dataArray[i];
            setOutputLevel(Math.min(1, sum / (dataArray.length * 140)));
          } else {
            // Smooth fallback energy pulse tied to playback state
            setOutputLevel(0.28 + Math.random() * 0.45);
          }
          outputRafRef.current = requestAnimationFrame(tick);
        };

        audio.onplay = () => {
          if (token !== speakTokenRef.current) return;
          setIsLoadingAudio(false);
          setIsSpeaking(true);
          setSpeakingPersonaId(personaId);
          outputRafRef.current = requestAnimationFrame(tick);
        };

        audio.onended = () => {
          if (token === speakTokenRef.current) {
            stopOutputMonitor();
            setIsSpeaking(false);
            setSpeakingPersonaId(null);
            audioElRef.current = null;
          }
          resolve();
        };

        audio.onerror = () => {
          if (token === speakTokenRef.current) {
            stopOutputMonitor();
            setIsSpeaking(false);
            setSpeakingPersonaId(null);
            audioElRef.current = null;
          }
          resolve();
        };

        audio.play().catch((err) => {
          setIsLoadingAudio(false);
          setTtsError(
            err instanceof Error && err.name === 'NotAllowedError'
              ? 'Browser paused audio autoplay. Press Replay Audio to hear the voice.'
              : 'Could not play audio clip. Press Replay Audio to retry.'
          );
          resolve();
        });
      });
    },
    [speechRate, stopOutputMonitor]
  );

  const speakWithBrowserFallback = useCallback(
    (text: string, personaId: string) => {
      if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
      stopSpeaking();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = speechRate;
      utterance.pitch = personaId === 'meera' || personaId === 'priya' || personaId === 'ananya' ? 1.08 : 0.94;
      utterance.onstart = () => {
        setIsSpeaking(true);
        setSpeakingPersonaId(personaId);
        setOutputLevel(0.45);
      };
      utterance.onend = () => {
        setIsSpeaking(false);
        setSpeakingPersonaId(null);
        setOutputLevel(0);
      };
      utterance.onerror = () => {
        setIsSpeaking(false);
        setSpeakingPersonaId(null);
        setOutputLevel(0);
      };
      window.speechSynthesis.speak(utterance);
    },
    [speechRate, stopSpeaking]
  );

  const speak = useCallback(
    async (text: string, personaId: string): Promise<void> => {
      const clean = text.trim();
      if (!clean) return;
      lastAudioRef.current = { text: clean, personaId };

      if (isMuted) {
        return;
      }

      stopSpeaking();
      const token = speakTokenRef.current;
      setTtsError(null);
      setIsLoadingAudio(true);
      setSpeakingPersonaId(personaId);

      try {
        const res = await fetch('/api/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: clean, personaId }),
        });

        if (token !== speakTokenRef.current) return;

        if (!res.ok) {
          const errData = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errData.error || `Voice synthesis failed (${res.status})`);
        }

        const data = (await res.json()) as { audioBase64: string; mimeType: string };
        lastAudioRef.current = {
          text: clean,
          personaId,
          base64: data.audioBase64,
          mimeType: data.mimeType || 'audio/wav',
        };

        await playBase64Audio(data.audioBase64, data.mimeType || 'audio/wav', personaId, token);
      } catch (err) {
        if (token !== speakTokenRef.current) return;
        setIsLoadingAudio(false);
        setIsSpeaking(false);
        setSpeakingPersonaId(null);
        setTtsError(err instanceof Error ? err.message : 'Unable to generate voice audio.');
      }
    },
    [isMuted, playBase64Audio, stopSpeaking]
  );

  const replayLast = useCallback(async () => {
    const last = lastAudioRef.current;
    if (!last) return;
    setTtsError(null);
    if (last.base64 && last.mimeType) {
      stopSpeaking();
      const token = speakTokenRef.current;
      await playBase64Audio(last.base64, last.mimeType, last.personaId, token);
      return;
    }
    await speak(last.text, last.personaId);
  }, [playBase64Audio, speak, stopSpeaking]);

  const useBrowserVoiceForLast = useCallback(() => {
    if (!lastAudioRef.current) return;
    setTtsError(null);
    speakWithBrowserFallback(lastAudioRef.current.text, lastAudioRef.current.personaId);
  }, [speakWithBrowserFallback]);

  const cleanupMicStream = useCallback(() => {
    if (micRafRef.current !== null) {
      cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    }
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }
    if (micCtxRef.current && micCtxRef.current.state !== 'closed') {
      micCtxRef.current.close().catch(() => undefined);
      micCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const startListening = useCallback(
    async (onLiveTranscript: (text: string) => void): Promise<boolean> => {
      setMicError(null);
      setInterimText('');
      finalSpeechRef.current = '';
      stopSpeaking();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setMicError('Microphone is not supported in this browser. You can type your answer instead.');
        return false;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        setMicPermission('granted');
        micStreamRef.current = stream;

        // Live volume meter via Web Audio AnalyserNode
        try {
          const AudioCtx =
            window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AudioCtx();
          micCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const buffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
          const tick = () => {
            if (!micStreamRef.current) return;
            analyser.getByteFrequencyData(buffer);
            let sum = 0;
            for (let i = 0; i < buffer.length; i++) sum += buffer[i];
            setMicLevel(Math.min(1, sum / (buffer.length * 115)));
            micRafRef.current = requestAnimationFrame(tick);
          };
          micRafRef.current = requestAnimationFrame(tick);
        } catch {
          // Non-fatal meter error
        }

        // MediaRecorder for reliable Gemini audio transcription on stop
        chunksRef.current = [];
        try {
          const preferredType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
            ? 'audio/webm;codecs=opus'
            : MediaRecorder.isTypeSupported('audio/webm')
              ? 'audio/webm'
              : '';
          const recorder = preferredType
            ? new MediaRecorder(stream, { mimeType: preferredType })
            : new MediaRecorder(stream);
          recorder.ondataavailable = (ev) => {
            if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
          };
          recorder.start(250);
          recorderRef.current = recorder;
        } catch {
          recorderRef.current = null;
        }

        // Instant streaming transcript via browser Web Speech API when available
        const Recognition = getSpeechRecognitionCtor();
        if (Recognition) {
          try {
            const rec = new Recognition();
            rec.continuous = true;
            rec.interimResults = true;
            rec.lang = 'en-IN';
            rec.onresult = (event) => {
              let interim = '';
              for (let i = event.resultIndex; i < event.results.length; i++) {
                const text = event.results[i][0].transcript;
                if (event.results[i].isFinal) {
                  finalSpeechRef.current = `${finalSpeechRef.current} ${text}`.trim();
                } else {
                  interim = `${interim} ${text}`.trim();
                }
              }
              setInterimText(interim);
              const combined = `${finalSpeechRef.current} ${interim}`.trim();
              if (combined) onLiveTranscript(combined);
            };
            rec.onerror = (ev) => {
              if (ev.error === 'not-allowed') {
                setMicError('Microphone access was blocked by the browser.');
              }
            };
            rec.start();
            recognitionRef.current = rec;
          } catch {
            recognitionRef.current = null;
          }
        }

        setIsListening(true);
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.toLowerCase().includes('denied') || msg.toLowerCase().includes('notallowed')) {
          setMicPermission('denied');
          setMicError('Microphone permission denied. Please allow mic access in your browser address bar, or type your answer.');
        } else {
          setMicError('Could not access your microphone. Make sure a mic is connected, or type your answer.');
        }
        return false;
      }
    },
    [stopSpeaking]
  );

  const stopListening = useCallback(async (): Promise<string> => {
    setIsListening(false);
    setInterimText('');

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // Ignore
      }
      recognitionRef.current = null;
    }

    const recordedBlob = await new Promise<Blob | null>((resolve) => {
      const rec = recorderRef.current;
      if (!rec || rec.state === 'inactive') {
        resolve(null);
        return;
      }
      rec.onstop = () => {
        const mime = rec.mimeType || 'audio/webm';
        const blob = chunksRef.current.length > 0 ? new Blob(chunksRef.current, { type: mime }) : null;
        chunksRef.current = [];
        resolve(blob);
      };
      try {
        rec.stop();
      } catch {
        resolve(null);
      }
    });
    recorderRef.current = null;

    cleanupMicStream();

    // Prefer Gemini transcription when we have a meaningful audio recording (> 1.5KB)
    const liveResult = finalSpeechRef.current.trim();
    if (recordedBlob && recordedBlob.size > 1500) {
      setIsTranscribing(true);
      try {
        const base64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onloadend = () => {
            const res = String(reader.result || '');
            const idx = res.indexOf(',');
            resolve(idx >= 0 ? res.slice(idx + 1) : res);
          };
          reader.onerror = () => reject(new Error('Failed to read audio recording.'));
          reader.readAsDataURL(recordedBlob);
        });

        const response = await fetch('/api/transcribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            audioBase64: base64,
            mimeType: recordedBlob.type || 'audio/webm',
          }),
        });

        if (response.ok) {
          const data = (await response.json()) as { transcript?: string };
          const text = (data.transcript || '').trim();
          setIsTranscribing(false);
          if (text) return text;
        }
      } catch {
        // Fall back smoothly to live speech recognition transcript
      }
      setIsTranscribing(false);
    }

    return liveResult;
  }, [cleanupMicStream]);

  useEffect(() => {
    return () => {
      stopSpeaking();
      cleanupMicStream();
      if (recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          // Ignore
        }
      }
    };
  }, [cleanupMicStream, stopSpeaking]);

  return {
    isSpeaking,
    speakingPersonaId,
    isLoadingAudio,
    ttsError,
    isMuted,
    setIsMuted,
    speechRate,
    setSpeechRate,
    outputLevel,
    speak,
    stopSpeaking,
    replayLast,
    useBrowserVoiceForLast,
    isListening,
    isTranscribing,
    micPermission,
    micError,
    setMicError,
    micLevel,
    interimText,
    startListening,
    stopListening,
  };
}
