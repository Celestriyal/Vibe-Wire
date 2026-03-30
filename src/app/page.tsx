'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { signInAnonymously } from 'firebase/auth';
import { auth } from '@/lib/firebase';
import { createRoom, checkRoom } from '@/lib/roomService';
import { Zap, ArrowRight, Hash, User, Lock } from 'lucide-react';

export default function LandingPage() {
  const router = useRouter();
  const [userName, setUserName] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [pin, setPin] = useState('');
  
  // Create state
  const [isCreating, setIsCreating] = useState(false);
  const [createPin, setCreatePin] = useState('');
  const [showCreatePin, setShowCreatePin] = useState(false);

  // Join state
  const [joinError, setJoinError] = useState('');
  const [isJoining, setIsJoining] = useState(false);
  const [pinRequired, setPinRequired] = useState(false);

  // General
  const [expiredNotice, setExpiredNotice] = useState('');
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    signInAnonymously(auth).then(() => setAuthReady(true)).catch(console.error);
    if (window.location.search.includes('reason=expired')) {
      setExpiredNotice('Room expired after 2 hours of inactivity.');
      window.history.replaceState({}, '', '/');
    }
  }, []);

  async function handleCreate() {
    if (!auth.currentUser) return;
    setIsCreating(true);
    sessionStorage.setItem('vibewire_name', userName.trim());
    
    // Store PIN in sessionStorage temporarily so the creator doesn't have to enter it to join
    if (createPin) {
      sessionStorage.setItem('vibewire_pin', createPin);
    } else {
      sessionStorage.removeItem('vibewire_pin');
    }

    try {
      const code = await createRoom(auth.currentUser.uid, createPin || undefined);
      router.push(`/room?code=${code}`);
    } catch { setIsCreating(false); }
  }

  async function handleJoin() {
    const code = joinCode.trim().toUpperCase();
    if (code.length !== 5) { setJoinError('Please enter a 5-character code.'); return; }
    setIsJoining(true); setJoinError('');
    sessionStorage.setItem('vibewire_name', userName.trim());
    if (pin) sessionStorage.setItem('vibewire_pin', pin);

    try {
      const status = await checkRoom(code, pin || undefined);
      if (status === 'not_found') { setJoinError('Invalid or expired code.'); setIsJoining(false); return; }
      if (status === 'full') { setJoinError('Room is full (max 50 users).'); setIsJoining(false); return; }
      if (status === 'pin_required') { 
        setJoinError('This room requires a PIN.'); 
        setPinRequired(true); 
        setIsJoining(false); 
        return; 
      }
      if (status === 'wrong_pin') {
        setJoinError('Incorrect PIN.');
        setIsJoining(false);
        return;
      }

      router.push(`/room?code=${code}`);
    } catch { setJoinError('Could not connect. Check Firebase config.'); setIsJoining(false); }
  }

  return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 relative overflow-hidden">
      <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
        <div className="absolute top-[-10%] left-[20%] w-[500px] h-[500px] rounded-full opacity-20 blur-[120px]"
          style={{ background: 'radial-gradient(circle, #7c3aed, transparent)' }} />
        <div className="absolute bottom-[-15%] right-[15%] w-[400px] h-[400px] rounded-full opacity-15 blur-[100px]"
          style={{ background: 'radial-gradient(circle, #2563eb, transparent)' }} />
      </div>

      <div className="animate-float-up flex items-center gap-3 mb-4">
        <div className="glow-btn p-2.5 rounded-xl flex items-center justify-center bg-white">
          {/* We'll use a new logo/icon here. A simple clean geometric shape or wave. */}
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-indigo-600">
            <path d="M2 12h4l3-9 5 18 3-9h5" />
          </svg>
        </div>
        <span className="text-3xl font-bold tracking-tight"
          style={{ background: 'linear-gradient(135deg, #a78bfa, #818cf8)', WebkitBackgroundClip: 'text', WebkitTextFillColor: 'transparent' }}>
          VibeWire
        </span>
      </div>

      <p className="animate-float-up text-center text-sm mb-8 max-w-xs leading-relaxed" style={{ color: 'var(--text-muted)' }}>
        Instant, guest-only chat rooms.<br />No accounts. No history. Just vibes.
      </p>

      {expiredNotice && (
        <div className="animate-float-up mb-4 px-4 py-2.5 rounded-xl text-sm text-amber-400 border border-amber-400/20"
          style={{ background: 'rgba(251,191,36,0.08)' }}>
          ⏱ {expiredNotice}
        </div>
      )}

      <div className="animate-float-up-delay w-full max-w-sm rounded-2xl p-6 border"
        style={{ background: 'var(--surface)', borderColor: 'var(--border)', boxShadow: '0 24px 64px rgba(0,0,0,0.5)' }}>

        {/* Global Name input */}
        <div className="mb-5 border-b pb-5" style={{ borderColor: 'var(--border)' }}>
          <label className="text-xs font-medium block mb-1.5" style={{ color: 'var(--text-muted)' }}>
            Your Name <span style={{ color: 'var(--text-muted)' }}>(optional)</span>
          </label>
          <div className="relative">
            <User size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
            <input type="text" value={userName} onChange={e => setUserName(e.target.value)}
              placeholder="e.g. Alex" maxLength={20}
              className="w-full pl-9 pr-3 py-2.5 rounded-xl text-sm outline-none"
              style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'white' }} />
          </div>
        </div>

        {/* Create */}
        <div className="mb-6">
          <div className="flex justify-between items-center mb-1.5">
            <label className="text-xs font-medium" style={{ color: 'var(--text-muted)' }}>Start a Room</label>
            <button 
              onClick={() => setShowCreatePin(!showCreatePin)}
              className="text-[10px] uppercase font-bold tracking-wider hover:text-white transition-colors"
              style={{ color: showCreatePin ? 'var(--accent-light)' : 'var(--text-muted)' }}
            >
              + Add PIN
            </button>
          </div>
          
          {showCreatePin && (
            <div className="relative mb-3 animate-float-up" style={{ animationDuration: '0.2s' }}>
              <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input type="text" value={createPin} onChange={e => setCreatePin(e.target.value)}
                placeholder="Set an optional PIN" maxLength={10}
                className="w-full pl-9 pr-3 py-2.5 rounded-xl text-sm outline-none"
                style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'white' }} />
            </div>
          )}

          <button onClick={handleCreate} disabled={isCreating || !authReady}
            className="glow-btn w-full items-center justify-center flex py-3 rounded-xl font-semibold text-white transition-all hover:opacity-90 active:scale-[0.98] disabled:opacity-50"
            style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)' }}>
            {isCreating ? 'Creating…' : 'Create a Vibe'}
          </button>
        </div>

        <div className="my-5 flex items-center gap-3">
          <div className="flex-1 h-px" style={{ background: 'var(--border)' }} />
          <span className="text-xs" style={{ color: 'var(--text-muted)' }}>or join existing</span>
          <div className="flex-1 h-px" style={{ background: 'var(--border)' }} />
        </div>

        {/* Join */}
        <div className="space-y-2">
          <div className="flex gap-2">
            <div className="relative flex-1">
              <Hash size={16} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input type="text" value={joinCode}
                onChange={e => { setJoinCode(e.target.value.toUpperCase()); setJoinError(''); setPinRequired(false); }}
                onKeyDown={e => e.key === 'Enter' && handleJoin()}
                placeholder="Room code" maxLength={5} disabled={!authReady}
                className="w-full pl-9 pr-3 py-3 rounded-xl text-sm font-mono font-medium tracking-widest outline-none placeholder:font-sans placeholder:tracking-normal disabled:opacity-50"
                style={{ background: 'var(--surface-2)', border: `1px solid ${joinError && !pinRequired ? '#ef4444' : 'var(--border)'}`, color: 'white' }} />
            </div>
            
            <button onClick={handleJoin} disabled={isJoining || !authReady}
              className="px-4 rounded-xl flex items-center gap-1 font-semibold text-sm transition-all hover:opacity-90 active:scale-[0.97] disabled:opacity-50"
              style={{ background: 'var(--surface-3)', color: 'white', border: '1px solid var(--border)' }}>
              {isJoining ? '…' : <><span>Join</span><ArrowRight size={15} /></>}
            </button>
          </div>

          {pinRequired && (
            <div className="relative animate-float-up" style={{ animationDuration: '0.2s' }}>
              <Lock size={15} className="absolute left-3 top-1/2 -translate-y-1/2" style={{ color: 'var(--text-muted)' }} />
              <input type="text" value={pin}
                onChange={e => { setPin(e.target.value); setJoinError(''); }}
                onKeyDown={e => e.key === 'Enter' && handleJoin()}
                placeholder="Enter room PIN"
                className="w-full pl-9 pr-3 py-3 rounded-xl text-sm outline-none"
                style={{ background: 'var(--surface-2)', border: `1px solid ${joinError && pinRequired ? '#ef4444' : 'var(--border)'}`, color: 'white' }} />
            </div>
          )}
        </div>

        {joinError && <p className="mt-2 text-xs text-red-400">{joinError}</p>}
        {!authReady && <p className="mt-3 text-center text-xs" style={{ color: 'var(--text-muted)' }}>Connecting…</p>}
      </div>

      <p className="animate-float-up-delay-2 mt-8 text-xs text-center" style={{ color: 'var(--text-muted)' }}>
        Rooms self-destruct when everyone leaves or after 2h. 👻<br/>
      </p>
    </main>
  );
}
