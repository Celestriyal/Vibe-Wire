import {
  ref, get, set, push, remove, onValue, onDisconnect,
  serverTimestamp, off,
} from 'firebase/database';
import { db } from './firebase';

const MAX_USERS = 50;

export interface ChatMessage {
  id: string; uid: string; name: string; text: string; timestamp: number; type: 'chat';
}
export interface SystemMessage {
  id: string; text: string; timestamp: number; type: 'system';
}
export type Message = ChatMessage | SystemMessage;
export interface Participant { uid: string; name: string; }

export function generateCode(): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  return Array.from({ length: 5 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
}

function sanitizeAndLinkify(str: string): string {
  const sanitized = str.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
                       .replace(/"/g,'&quot;').replace(/'/g,'&#x27;');
  const urlRegex = /(https?:\/\/[^\s]+)/g;
  return sanitized.replace(urlRegex, (url) => {
    return `<a href="${url}" target="_blank" rel="noopener noreferrer" style="text-decoration: underline; text-underline-offset: 2px;">${url}</a>`;
  });
}

export async function createRoom(uid: string, pin?: string): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const code = generateCode();
    const infoRef = ref(db, `rooms/${code}/info`);
    if (!(await get(infoRef)).exists()) {
      const info: any = { createdAt: serverTimestamp(), creatorId: uid };
      if (pin) info.pin = pin;
      await set(infoRef, info);
      await set(ref(db, `rooms/${code}/lastActivity`), serverTimestamp());
      return code;
    }
  }
  throw new Error('Could not generate a unique room code.');
}

export async function checkRoom(code: string, pin?: string): Promise<'ok' | 'not_found' | 'full' | 'wrong_pin' | 'pin_required'> {
  const infoSnap = await get(ref(db, `rooms/${code}/info`));
  if (!infoSnap.exists()) return 'not_found';
  
  const roomInfo = infoSnap.val();
  if (roomInfo.pin) {
    if (!pin) return 'pin_required';
    if (roomInfo.pin !== pin) return 'wrong_pin';
  }

  const snap = await get(ref(db, `rooms/${code}/presence`));
  if (snap.exists() && Object.keys(snap.val()).length >= MAX_USERS) return 'full';
  return 'ok';
}

export async function joinRoom(code: string, uid: string, customName?: string): Promise<string> {
  const snap = await get(ref(db, `rooms/${code}/presence`));
  const existing: Record<string, string> = snap.exists() ? snap.val() : {};

  let guestName: string;
  if (customName?.trim()) {
    guestName = sanitizeAndLinkify(customName.trim()).slice(0, 20);
  } else {
    const nums = new Set(Object.values(existing).map(n => parseInt(n.replace('Guest ', ''))));
    let n = 1; while (nums.has(n)) n++;
    guestName = `Guest ${n}`;
  }

  const myRef = ref(db, `rooms/${code}/presence/${uid}`);
  await onDisconnect(myRef).remove();
  await set(myRef, guestName);
  await pushSystemMessage(code, `${guestName} has joined the room`);
  return guestName;
}

export async function changeName(code: string, uid: string, oldName: string, newName: string): Promise<string> {
  const cleanName = sanitizeAndLinkify(newName.trim()).slice(0, 20);
  if (!cleanName || cleanName === oldName) return oldName;

  const myRef = ref(db, `rooms/${code}/presence/${uid}`);
  await set(myRef, cleanName);
  await pushSystemMessage(code, `${oldName} changed their name to ${cleanName}`);
  return cleanName;
}

export async function leaveRoom(code: string, uid: string, guestName: string): Promise<void> {
  const myRef = ref(db, `rooms/${code}/presence/${uid}`);
  await onDisconnect(myRef).cancel();
  await pushSystemMessage(code, `${guestName} has disconnected`);
  await remove(myRef);
  const snap = await get(ref(db, `rooms/${code}/presence`));
  if (!snap.exists()) await remove(ref(db, `rooms/${code}`));
}

export async function sendMessage(code: string, uid: string, name: string, text: string): Promise<void> {
  const clean = sanitizeAndLinkify(text.trim());
  if (!clean) return;
  await push(ref(db, `rooms/${code}/messages`), { uid, name, text: clean, timestamp: serverTimestamp() });
  await set(ref(db, `rooms/${code}/lastActivity`), serverTimestamp());
}

async function pushSystemMessage(code: string, text: string): Promise<void> {
  await push(ref(db, `rooms/${code}/messages`), {
    uid: '__system__', name: '__system__', text, timestamp: serverTimestamp(),
  });
}

export function subscribeMessages(code: string, onUpdate: (m: Message[]) => void): () => void {
  const r = ref(db, `rooms/${code}/messages`);
  const cb = onValue(r, snap => {
    if (!snap.exists()) { onUpdate([]); return; }
    const raw = snap.val() as Record<string, { uid: string; name: string; text: string; timestamp: number }>;
    const msgs: Message[] = Object.entries(raw).map(([id, m]) =>
      m.uid === '__system__'
        ? { id, type: 'system' as const, text: m.text, timestamp: m.timestamp ?? 0 }
        : { id, type: 'chat' as const, uid: m.uid, name: m.name, text: m.text, timestamp: m.timestamp ?? 0 }
    ).sort((a, b) => a.timestamp - b.timestamp);
    onUpdate(msgs);
  });
  return () => off(r, 'value', cb);
}

export function subscribeParticipants(code: string, onUpdate: (p: Participant[]) => void): () => void {
  const r = ref(db, `rooms/${code}/presence`);
  const cb = onValue(r, snap => {
    if (!snap.exists()) { onUpdate([]); return; }
    onUpdate(Object.entries(snap.val() as Record<string, string>).map(([uid, name]) => ({ uid, name })));
  });
  return () => off(r, 'value', cb);
}

export function subscribePresence(code: string, onEmpty: () => void): () => void {
  const r = ref(db, `rooms/${code}/presence`);
  const cb = onValue(r, snap => { if (!snap.exists()) onEmpty(); });
  return () => off(r, 'value', cb);
}

export async function deleteRoom(code: string): Promise<void> {
  await remove(ref(db, `rooms/${code}`));
}
