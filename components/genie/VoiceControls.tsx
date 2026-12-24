"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, Square, Volume2 } from "lucide-react";

type RecognitionResult = {
  isFinal: boolean;
  0: { transcript: string };
};

type RecognitionEvent = {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
};

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};

type RecognitionConstructor = new () => Recognition;

type VoiceWindow = {
  SpeechRecognition?: RecognitionConstructor;
  webkitSpeechRecognition?: RecognitionConstructor;
};

function getRecognitionConstructor() {
  const browser = window as unknown as VoiceWindow;

  return (
    browser.SpeechRecognition ||
    browser.webkitSpeechRecognition
  );
}

interface Props {
  disabled: boolean;
  listening: boolean;
  reply: string;
  onListeningChange: (value: boolean) => void;
  onTranscript: (transcript: string) => void;
}

const recognitionErrors: Record<string, string> = {
  "not-allowed":
    "Microphone permission was denied. Enable it in your browser settings.",
  "service-not-allowed":
    "Speech recognition is unavailable in this browser.",
  "audio-capture":
    "No working microphone was detected.",
  "no-speech":
    "No speech was detected. Please try again.",
  network:
    "The browser speech service could not connect. Please use text chat.",
};

export default function VoiceControls({
  disabled,
  listening,
  reply,
  onListeningChange,
  onTranscript,
}: Props) {
  const [language, setLanguage] = useState("en-IN");

  const [recognitionAvailable, setRecognitionAvailable] =
    useState(false);

  const [speechAvailable, setSpeechAvailable] =
    useState(false);

  const [speaking, setSpeaking] = useState(false);
  const [notice, setNotice] = useState("");

  const recognitionRef = useRef<Recognition | null>(null);

  const utteranceRef =
    useRef<SpeechSynthesisUtterance | null>(null);

  useEffect(() => {
    setRecognitionAvailable(
      Boolean(getRecognitionConstructor())
    );

    setSpeechAvailable(
      "speechSynthesis" in window &&
      "SpeechSynthesisUtterance" in window
    );

    return () => {
      const recognition = recognitionRef.current;
      recognitionRef.current = null;

      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;

        try {
          recognition.abort();
        } catch {
          // Already stopped.
        }
      }

      const utterance = utteranceRef.current;
      utteranceRef.current = null;

      if (utterance) {
        utterance.onend = null;
        utterance.onerror = null;
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  useEffect(() => {
    if (!disabled) return;

    const recognition = recognitionRef.current;

    if (recognition) {
      try {
        recognition.abort();
      } catch {
        // Already stopped.
      }
    }

    if (utteranceRef.current) {
      window.speechSynthesis.cancel();
    }
  }, [disabled]);

  function stopSpeaking() {
    const utterance = utteranceRef.current;
    utteranceRef.current = null;

    if (utterance) {
      utterance.onend = null;
      utterance.onerror = null;
      window.speechSynthesis.cancel();
    }

    setSpeaking(false);
  }

  function toggleListening() {
    if (disabled) return;

    const current = recognitionRef.current;

    if (current) {
      try {
        current.stop();
        setNotice("Finishing transcription...");
      } catch {
        recognitionRef.current = null;
        onListeningChange(false);
      }

      return;
    }

    const Constructor = getRecognitionConstructor();

    if (!Constructor) {
      setNotice(
        "Voice recognition is not supported in this browser."
      );
      return;
    }

    stopSpeaking();

    const recognition = new Constructor();

    recognition.lang = language;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    let receivedTranscript = false;

    function finish(message: string) {
      if (recognitionRef.current !== recognition) {
        return;
      }

      recognitionRef.current = null;
      onListeningChange(false);
      setNotice(message);
    }

    recognition.onresult = event => {
      if (recognitionRef.current !== recognition) {
        return;
      }

      const parts: string[] = [];

      for (
        let index = event.resultIndex;
        index < event.results.length;
        index++
      ) {
        const result = event.results[index];

        if (result.isFinal) {
          parts.push(result[0].transcript);
        }
      }

      const transcript = parts.join(" ").trim();

      if (transcript) {
        receivedTranscript = true;
        onTranscript(transcript);
      }
    };

    recognition.onerror = event => {
      const message =
        event.error === "aborted"
          ? "Voice input stopped."
          : recognitionErrors[event.error] ||
            "Voice recognition failed. Please try again.";

      finish(message);
    };

    recognition.onend = () => {
      finish(
        receivedTranscript
          ? "Transcript ready. Review it before sending."
          : "No speech captured. Please try again."
      );
    };

    recognitionRef.current = recognition;

    onListeningChange(true);
    setNotice("Listening... Speak your food request.");

    try {
      recognition.start();
    } catch {
      finish("Could not start voice recognition.");
    }
  }

  function toggleSpeaking() {
    if (speaking) {
      stopSpeaking();
      return;
    }

    if (!speechAvailable || !reply.trim() || listening) {
      return;
    }

    const text = reply
      .replace(/\*\*/g, "")
      .replace(/`/g, "")
      .replace(/₹/g, " rupees ")
      .trim();

    const utterance =
      new SpeechSynthesisUtterance(text);

    utterance.lang =
      /[\u0900-\u097F]/.test(text)
        ? "hi-IN"
        : language;

    utterance.rate = 0.95;

    const voice = window.speechSynthesis
      .getVoices()
      .find(
        candidate =>
          candidate.lang.toLowerCase() ===
          utterance.lang.toLowerCase()
      );

    if (voice) {
      utterance.voice = voice;
    }

    utterance.onend = () => {
      if (utteranceRef.current === utterance) {
        utteranceRef.current = null;
        setSpeaking(false);
      }
    };

    utterance.onerror = () => {
      if (utteranceRef.current === utterance) {
        utteranceRef.current = null;
        setSpeaking(false);
        setNotice("Speech playback stopped.");
      }
    };

    stopSpeaking();

    utteranceRef.current = utterance;
    setSpeaking(true);
    setNotice("");

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      stopSpeaking();
      setNotice("Speech playback is unavailable.");
    }
  }

  return (
    <div className="voice-controls">
      <div className="voice-toolbar">
        <button
          type="button"
          className="voice-button"
          data-active={listening}
          disabled={disabled || !recognitionAvailable}
          onClick={toggleListening}
          aria-label={
            listening
              ? "Stop recording"
              : "Start voice input"
          }
          aria-pressed={listening}
          title="Microphone input is processed by your browser"
        >
          {listening
            ? <Square size={15} />
            : <Mic size={16} />}

          {listening ? "Stop recording" : "Speak"}
        </button>

        <select
          className="voice-language"
          value={language}
          disabled={disabled || listening}
          onChange={event => setLanguage(event.target.value)}
          aria-label="Speech language"
        >
          <option value="en-IN">English (India)</option>
          <option value="hi-IN">Hindi</option>
        </select>

        <button
          type="button"
          className="voice-button"
          data-active={speaking}
          disabled={
            disabled ||
            listening ||
            !speechAvailable ||
            !reply.trim()
          }
          onClick={toggleSpeaking}
          aria-pressed={speaking}
          aria-label={
            speaking ? "Stop playback" : "Read latest reply"
          }
        >
          {speaking
            ? <Square size={15} />
            : <Volume2 size={16} />}

          {speaking ? "Stop playback" : "Read reply"}
        </button>
      </div>

      <p className="voice-notice" aria-live="polite">
        {notice ||
          (!recognitionAvailable
            ? "Voice input is unavailable in this browser. Text chat is active."
            : "Speak, review your transcription, then send.")}
      </p>
    </div>
  );
}
