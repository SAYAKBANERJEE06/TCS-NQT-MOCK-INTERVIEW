import { useEffect, useRef, useState } from 'react';
import { Video, VideoOff } from 'lucide-react';

interface WebcamPipProps {
  className?: string;
}

export function WebcamPip({ className = '' }: WebcamPipProps) {
  const [enabled, setEnabled] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    let cancelled = false;
    async function startCam() {
      setError(null);
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setError('Camera unavailable');
        setEnabled(false);
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 320 }, height: { ideal: 240 }, facingMode: 'user' },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      } catch {
        if (!cancelled) {
          setError('Camera blocked');
          setEnabled(false);
        }
      }
    }

    if (enabled) {
      void startCam();
    } else if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }

    return () => {
      cancelled = true;
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, [enabled]);

  return (
    <div className={`flex flex-col items-end gap-1.5 ${className}`}>
      {enabled && (
        <div className="w-28 sm:w-36 aspect-[4/3] rounded-lg overflow-hidden bg-slate-900 border border-white/25 shadow-md">
          <video
            ref={videoRef}
            autoPlay
            muted
            playsInline
            className="w-full h-full object-cover -scale-x-100"
          />
        </div>
      )}
      <button
        type="button"
        onClick={() => setEnabled((prev) => !prev)}
        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-white bg-black/60 hover:bg-black/75 backdrop-blur-sm border border-white/20 rounded-md transition-colors whitespace-nowrap shrink-0"
      >
        {enabled ? <VideoOff className="w-3.5 h-3.5" /> : <Video className="w-3.5 h-3.5" />}
        <span>{enabled ? 'Hide Camera' : 'Show Camera'}</span>
      </button>
      {error && (
        <span className="text-[11px] text-white bg-black/65 px-2 py-0.5 rounded">
          {error}
        </span>
      )}
    </div>
  );
}
