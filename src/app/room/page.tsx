'use client';

import { Suspense, useEffect, useRef, useState, useCallback } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { signInAnonymously } from 'firebase/auth';
import { get, ref } from 'firebase/database';
import { auth, db } from '@/lib/firebase';
import {
  joinRoom, leaveRoom, sendMessage, checkRoom, changeName,
  subscribeMessages, subscribePresence, subscribeParticipants, deleteRoom,
  type Message, type Participant,
} from '@/lib/roomService';
import { ArrowLeft, Copy, Check, Send, Zap, Wifi, WifiOff, Users, Edit2, Lock } from 'lucide-react';

const INACTIVE_MS = 2 * 60 * 60 * 1000;
const WARN_MS = INACTIVE_MS - (5 * 60 * 1000); // 5 mins before expiry

function HashIcon({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="4" y1="9" x2="20" y2="9" /><line x1="4" y1="15" x2="20" y2="15" />
      <line x1="10" y1="3" x2="8" y2="21" /><line x1="16" y1="3" x2="14" y2="21" />
    </svg>
  );
}

function avatarColor(uid: string) {
  const palette = ['#7c3aed','#4f46e5','#0891b2','#059669','#d97706'];
  return palette[uid.split('').reduce((a, c) => a + c.charCodeAt(0), 0) % palette.length];
}

function ChatRoomContent() {
  const searchParams = useSearchParams();
  const code = searchParams.get('code');
  const router = useRouter();
  
  const [messages, setMessages]       = useState<Message[]>([]);
  const [participants, setParticipants] = useState<Participant[]>([]);
  const [inputText, setInputText]     = useState('');
  const [myUid, setMyUid]             = useState<string | null>(null);
  const [myName, setMyName]           = useState<string | null>(null);
  const [connected, setConnected]     = useState(false);
  const [pageError, setPageError]     = useState('');
  const [codeCopied, setCodeCopied]   = useState(false);
  const [isPinProtected, setIsPinProtected] = useState(false);
  
  // Name changing
  const [isEditingName, setIsEditingName] = useState(false);
  const [editNameInput, setEditNameInput] = useState('');

  // Inactivity warning
  const [showWarning, setShowWarning] = useState(false);

  const messagesEndRef = useRef<HTMLDivElement>(null);
  const inputRef       = useRef<HTMLInputElement>(null);
  const myUidRef       = useRef<string | null>(null);
  const myNameRef      = useRef<string | null>(null);
  const leaveCalledRef = useRef(false);

  useEffect(() => { myUidRef.current  = myUid;  }, [myUid]);
  useEffect(() => { myNameRef.current = myName; }, [myName]);
  useEffect(() => { messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  // ── Main setup ──────────────────────────────────────────────────────────────
  useEffect(() => {
    let unsubMsgs: (() => void) | null = null;
    let unsubPres: (() => void) | null = null;
    let unsubPart: (() => void) | null = null;

    async function setup() {
      if (!code) { setPageError('No room code provided.'); return; }

      let user = auth.currentUser;
      if (!user) { const c = await signInAnonymously(auth); user = c.user; }
      const uid = user.uid;
      setMyUid(uid);

      const savedPin = sessionStorage.getItem('vibewire_pin') || undefined;
      const status = await checkRoom(code, savedPin);
      
      if (status === 'not_found') { setPageError('Invalid or expired code.'); return; }
      if (status === 'full')      { setPageError('Room is full (max 50 users).'); return; }
      if (status === 'pin_required' || status === 'wrong_pin') {
        // If they navigate directly here but need a PIN, kick them to home
        setPageError('This room requires a correct PIN.'); return; 
      }

      // Check if it's PIN protected just for UI badge
      const infoSnap = await get(ref(db, `rooms/${code}/info`));
      setIsPinProtected(!!infoSnap.val()?.pin);

      const storedName = sessionStorage.getItem('vibewire_name') || '';
      const guestName  = await joinRoom(code, uid, storedName || undefined);
      setMyName(guestName);
      setConnected(true);

      unsubMsgs = subscribeMessages(code, setMessages);
      unsubPart = subscribeParticipants(code, setParticipants);
      unsubPres = subscribePresence(code, async () => {
        await deleteRoom(code);
        router.push('/');
      });
    }

    setup().catch((err) => { console.error(err); setPageError('Failed to connect. Try again.'); });

    return () => {
      unsubMsgs?.(); unsubPres?.(); unsubPart?.();
      const uid = myUidRef.current; const name = myNameRef.current;
      if (uid && name && !leaveCalledRef.current && code) {
        leaveCalledRef.current = true;
        leaveRoom(code, uid, name).catch(console.error);
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  // ── beforeunload cleanup ───────────────────────────────────────────────────
  useEffect(() => {
    const handler = () => {
      const uid = myUidRef.current; const name = myNameRef.current;
      if (uid && name && !leaveCalledRef.current && code) {
        leaveCalledRef.current = true;
        leaveRoom(code, uid, name).catch(console.error);
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [code]);

  // ── Inactivity check ─────────────────────────────────────────────────
  useEffect(() => {
    if (!connected || !code) return;
    const id = setInterval(async () => {
      const snap = await get(ref(db, `rooms/${code}/lastActivity`)).catch(() => null);
      if (!snap?.exists()) return;
      
      const elapsed = Date.now() - (snap.val() as number);
      if (elapsed > INACTIVE_MS) {
        await deleteRoom(code);
        router.push('/?reason=expired');
      } else if (elapsed > WARN_MS) {
        setShowWarning(true);
      } else {
        setShowWarning(false);
      }
    }, 30_000); // Check every 30s
    return () => clearInterval(id);
  }, [connected, code, router]);

  // ── Send ───────────────────────────────────────────────────────────────────
  const handleSend = useCallback(async () => {
    const text = inputText.trim();
    if (!text || !myUid || !myName || !code) return;
    setInputText('');
    await sendMessage(code, myUid, myName, text);
    inputRef.current?.focus();
  }, [inputText, myUid, myName, code]);

  // ── Name Change ────────────────────────────────────────────────────────────
  const handleNameChangeSubmit = async () => {
    if (!myUid || !myName || !code) return;
    const newName = await changeName(code, myUid, myName, editNameInput);
    setMyName(newName);
    sessionStorage.setItem('vibewire_name', newName);
    setIsEditingName(false);
  };

  const startNameEdit = () => {
    setEditNameInput(myName || '');
    setIsEditingName(true);
  };

  function copyCode() {
    if (!code) return;
    navigator.clipboard.writeText(code).then(() => {
      setCodeCopied(true); setTimeout(() => setCodeCopied(false), 2000);
    });
  }

  // ── Error ──────────────────────────────────────────────────────────────────
  if (pageError || !code) return (
    <main className="min-h-screen flex flex-col items-center justify-center px-4 text-center">
      <div className="text-5xl mb-4">⚠️</div>
      <h2 className="text-xl font-bold text-white mb-2">{pageError || 'Room code missing.'}</h2>
      <button onClick={() => router.push('/')}
        className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-semibold text-white mt-4"
        style={{ background: 'var(--surface-3)' }}>
        <ArrowLeft size={15} /> Go Home
      </button>
    </main>
  );

  // ── Chat UI ────────────────────────────────────────────────────────────────
  return (
    <main className="flex flex-col h-screen max-h-[100dvh] relative" style={{ background: 'var(--surface)' }}>
      
      {/* Toast Warning */}
      {showWarning && (
        <div className="absolute top-16 left-1/2 -translate-x-1/2 z-50 bg-amber-500 text-black px-4 py-2 rounded-full text-xs font-bold shadow-lg animate-float-up">
          Room will expire in less than 5 minutes due to inactivity. Send a message to keep it alive!
        </div>
      )}

      {/* Header */}
      <header className="flex items-center justify-between px-4 py-3 border-b shrink-0 z-10 relative"
        style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
        <div className="flex items-center gap-3 min-w-0">
          <button onClick={() => router.push('/')} className="p-1.5 rounded-lg hover:opacity-70 transition-opacity shrink-0" style={{ color: 'var(--text-muted)' }}>
            <ArrowLeft size={18} />
          </button>
          
          <div className="p-1.5 rounded-lg flex items-center justify-center bg-white shrink-0">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-indigo-600">
              <path d="M2 12h4l3-9 5 18 3-9h5" />
            </svg>
          </div>
          
          <div className="min-w-0 flex-1 flex flex-col justify-center">
            <p className="text-sm font-bold text-white leading-tight flex items-center gap-1.5">
              VibeWire {isPinProtected && <Lock size={10} className="text-amber-400" />}
            </p>
            {isEditingName ? (
              <div className="flex items-center gap-1 mt-0.5">
                <input 
                  autoFocus
                  type="text" 
                  value={editNameInput} 
                  onChange={e => setEditNameInput(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleNameChangeSubmit(); if (e.key === 'Escape') setIsEditingName(false); }}
                  onBlur={handleNameChangeSubmit}
                  maxLength={20}
                  className="bg-transparent text-xs text-white border-b outline-none w-24" 
                  style={{ borderColor: 'var(--accent-light)' }} 
                />
              </div>
            ) : (
              <button onClick={startNameEdit} className="text-xs leading-tight flex items-center gap-1 hover:text-white transition-colors truncate text-left" style={{ color: 'var(--text-muted)' }}>
                {myName ?? 'Connecting…'} <Edit2 size={10} />
              </button>
            )}
          </div>
        </div>
        
        <div className="flex items-center gap-2 shrink-0">
          {connected ? <Wifi size={14} className="text-emerald-400" /> : <WifiOff size={14} className="text-red-400" />}
          <button onClick={copyCode}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-mono font-bold transition-all hover:opacity-80 active:scale-95"
            style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'var(--accent-light)' }}>
            <HashIcon size={12} />{code}
            {codeCopied ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
          </button>
        </div>
      </header>

      {/* Mobile participants strip */}
      <div className="flex md:hidden items-center gap-2 px-4 py-2 border-b shrink-0 overflow-x-auto"
        style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
        <Users size={13} className="shrink-0" style={{ color: 'var(--text-muted)' }} />
        {participants.length === 0
          ? <span className="text-xs" style={{ color: 'var(--text-muted)' }}>No one yet…</span>
          : participants.map(p => (
            <div key={p.uid} className="flex items-center gap-1.5 shrink-0 px-2.5 py-1 rounded-full text-xs font-medium"
              style={{ background: 'var(--surface-3)', color: p.uid === myUid ? 'var(--accent-light)' : '#e5e7eb' }}>
              <div className="w-2 h-2 rounded-full" style={{ background: avatarColor(p.uid) }} />
              {p.name}{p.uid === myUid ? ' (You)' : ''}
            </div>
          ))}
      </div>

      {/* Body */}
      <div className="flex flex-1 overflow-hidden">

        {/* Desktop sidebar */}
        <aside className="hidden md:flex flex-col w-56 shrink-0 border-r overflow-y-auto"
          style={{ borderColor: 'var(--border)', background: 'var(--surface-2)' }}>
          <div className="px-4 pt-5 pb-3">
            <div className="flex items-center gap-2 mb-4">
              <Users size={13} style={{ color: 'var(--text-muted)' }} />
              <p className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: 'var(--text-muted)' }}>
                People ({participants.length}/50)
              </p>
            </div>
            <div className="space-y-2">
              {participants.length === 0
                ? <p className="text-xs" style={{ color: 'var(--text-muted)' }}>No one yet…</p>
                : participants.map(p => (
                  <div key={p.uid} className="flex items-center gap-2.5 p-2 rounded-xl"
                    style={{ background: 'var(--surface-3)' }}>
                    <div className="w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold text-white shrink-0"
                      style={{ background: avatarColor(p.uid) }}>
                      {p.name.charAt(0).toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-white truncate leading-tight">{p.name}</p>
                      {p.uid === myUid && <p className="text-[10px]" style={{ color: 'var(--accent-light)' }}>You</p>}
                    </div>
                    <div className="w-2 h-2 rounded-full bg-emerald-400 shrink-0 ml-auto" />
                  </div>
                ))}
            </div>
          </div>
          <div className="mt-auto px-4 py-4 border-t" style={{ borderColor: 'var(--border)' }}>
            <p className="text-[10px] uppercase tracking-wider mb-1" style={{ color: 'var(--text-muted)' }}>Room Code</p>
            <p className="text-sm font-mono font-bold flex items-center gap-2" style={{ color: 'var(--accent-light)' }}>
              {code} {isPinProtected && <Lock size={12} className="text-amber-400" />}
            </p>
            <p className="text-[10px] mt-2" style={{ color: 'var(--text-muted)' }}>Auto-expires after 2h inactivity</p>
          </div>
        </aside>

        {/* Chat area */}
        <div className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 overflow-y-auto px-5 sm:px-10 py-4 space-y-2 relative">
            {messages.length === 0 && connected && (
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none pb-20">
                <div className="text-4xl mb-3">👋</div>
                <p className="text-sm font-medium text-white">You&apos;re in room {code}</p>
                <p className="text-xs mt-1 max-w-[200px] text-center" style={{ color: 'var(--text-muted)' }}>
                  {isPinProtected ? 'Share the code AND the PIN to invite someone!' : 'Share the code above to invite someone!'}
                </p>
              </div>
            )}
            
            {messages.map(msg => {
              if (msg.type === 'system') return (
                <div key={msg.id} className="flex justify-center my-2">
                  <span className="text-xs px-3 py-1 rounded-full text-center max-w-[80%]"
                    style={{ background: 'var(--surface-3)', color: 'var(--text-muted)' }}>{msg.text}</span>
                </div>
              );
              const isOwn = msg.uid === myUid;
              return (
                <div key={msg.id} className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                  <div className="max-w-[85%] sm:max-w-[72%] space-y-0.5">
                    {!isOwn && <p className="text-[10px] ml-1" style={{ color: 'var(--text-muted)' }}>{msg.name}</p>}
                    <div className="px-4 py-2.5 rounded-2xl text-sm leading-relaxed break-words"
                      style={isOwn
                        ? { background: 'linear-gradient(135deg, #7c3aed, #4f46e5)', color: 'white', borderBottomRightRadius: '4px' }
                        : { background: 'var(--surface-3)', color: '#e5e7eb', borderBottomLeftRadius: '4px' }}
                      dangerouslySetInnerHTML={{ __html: msg.text }} />
                    <p className={`text-[10px] ${isOwn ? 'text-right mr-1' : 'ml-1'}`} style={{ color: 'var(--text-muted)' }}>
                      {msg.timestamp ? new Date(msg.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}
                    </p>
                  </div>
                </div>
              );
            })}
            <div ref={messagesEndRef} />
          </div>

          {/* Input */}
          <div className="px-4 sm:px-10 py-3 border-t shrink-0 relative z-10"
            style={{ borderColor: 'var(--border)', background: 'var(--surface)' }}>
            <div className="flex gap-2 mx-auto">
              <input ref={inputRef} type="text" value={inputText}
                onChange={e => setInputText(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(); } }}
                placeholder={connected ? 'Type a message…' : 'Connecting…'}
                disabled={!connected}
                className="flex-1 px-4 py-3 rounded-xl text-sm outline-none transition-colors disabled:opacity-50"
                style={{ background: 'var(--surface-2)', border: '1px solid var(--border)', color: 'white' }} />
              <button onClick={handleSend} disabled={!connected || !inputText.trim()}
                className="px-4 rounded-xl flex items-center justify-center transition-all hover:opacity-90 active:scale-95 disabled:opacity-40"
                style={{ background: 'linear-gradient(135deg, #7c3aed, #4f46e5)', minWidth: '48px' }}>
                <Send size={18} className="text-white" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}

export default function Page() {
  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center">Loading room...</div>}>
      <ChatRoomContent />
    </Suspense>
  );
}
