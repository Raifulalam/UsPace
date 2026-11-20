import type { Descriptor } from '@couples/media-core';
export type User = { id: string; username: string; email: string; displayName: string; role: string; coupleId: string | null; emailVerified: boolean; readReceipts: boolean };
export type Member = { id: string; username?: string; displayName?: string };
export type Couple = { id: string; name: string; theme: string; status: 'pending' | 'active' | 'closed' | 'suspended'; keyVersion: number; messageTtlSec: number; anniversaryDate: string | null; members: Member[] };
export type Device = { id: string; userId: string; publicKey: string; label: string; isMine: boolean; hasKey?: boolean; createdAt: string };
export type Invitation = { id: string; status: string; expiresAt: string; acceptedAt: string | null; invitee: { id: string; username: string; displayName: string } | null };
export type Kind = 'text' | 'media' | 'sticker' | 'heart';
export type WireMessage = { mediaIds?: string[]; editedAt?: string | null; pinned?: boolean; id: string; senderId: string; senderDeviceId: string; clientMsgId: string; keyVersion: number; kind: Kind; deleted: boolean; nonce: string | null; ciphertext: string | null; expiresAt: string | null; createdAt: string };
export type ChatMessage = { media?: Descriptor[]; replyTo?: string; sticker?: string; editedAt?: string | null; pinned?: boolean; id: string | null; clientMsgId: string; senderId: string; kind: Kind; text: string | null; state: 'ok' | 'sending' | 'failed' | 'deleted' | 'locked' | 'tampered'; createdAt: string };
export type SyncState = { keyVersion: number; devices: Device[]; haveCurrent: boolean; pending: Device[] };
export type Sealed = { keyVersion: number; nonce: string; ciphertext: string };
export type DailyWire = Sealed & { userId: string; day: string; updatedAt: string };
export type DailyView = { day: string; mine: DailyWire | null; partnerAnswered: boolean; partner: DailyWire | null; locked: boolean };
export type DailyEntry = { day: string; mine: DailyWire; partner: DailyWire | null; favorite: boolean };
export type QuizWire = Sealed & {
  id: string; createdBy: string; clientQuizId: string; status: 'open' | 'completed'; createdAt: string; mine: boolean;
  key: { nonce: string; ciphertext: string } | null; guess: (Sealed & { userId: string; at: string }) | null;
};
export type NoteWire = Sealed & {
  id: string; fromId: string; toId: string; clientNoteId: string; mediaIds: string[]; deliverAt: string; deliveredAt: string | null; readAt: string | null; delivered: boolean; createdAt: string;
};
export type MilestoneWire = Sealed & { id: string; createdBy: string; clientId: string; date: string; repeat: 'none' | 'yearly' };
export type MoodWire = Sealed & { userId: string; updatedAt: string };
export type WireReaction = { messageId: string; userId: string; keyVersion: number; nonce: string; ciphertext: string };
export type ReadState = { mine: string | null; partner: string | null; unread: number; receiptsEnabled: boolean };
