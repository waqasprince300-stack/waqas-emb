import React, { useEffect, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import {
  isPaymentSoundMuted,
  subscribePaymentSoundMuted,
  togglePaymentSoundMuted,
} from '../utils/paymentFeedback';

export default function SoundToggle({ compact = false }) {
  const [muted, setMuted] = useState(isPaymentSoundMuted);

  useEffect(() => {
    return subscribePaymentSoundMuted(setMuted);
  }, []);

  if (compact) {
    return (
      <button
        type="button"
        onClick={() => togglePaymentSoundMuted()}
        className="sg-sound-pill-btn"
        title={muted ? 'Payment sound muted — click to unmute' : 'Payment sound on — click to mute'}
        aria-label={muted ? 'Unmute payment sound' : 'Mute payment sound'}
      >
        {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
        <span>{muted ? 'Sound Off' : 'Sound On'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => togglePaymentSoundMuted()}
      className={`sg-sidebar-sound-btn${muted ? ' is-muted' : ''}`}
      title={muted ? 'Payment tune band hai — on karne ke liye click karein' : 'Payment tune on hai — mute karne ke liye click karein'}
      aria-label={muted ? 'Unmute payment tune' : 'Mute payment tune'}
    >
      {muted ? <VolumeX size={15} /> : <Volume2 size={15} />}
      <span>{muted ? 'Payment Tune: Off' : 'Payment Tune: On'}</span>
    </button>
  );
}
