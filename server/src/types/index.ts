export interface WatchState {
  url: string;
  playing: boolean;
  time: number;
  rate: number;
  subtitleUrl?: string;
  updatedAt: number;
}

export interface WatchSnapshot {
  url: string;
  playing: boolean;
  time: number;
  rate: number;
  subtitleUrl?: string;
}

export interface QueueItem {
  id: string;
  url: string;
  subtitleUrl?: string;
  addedBy: string;
  votes: string[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  text: string;
  sentAt: number;
}

export interface RoomMember {
  id: string;
  name: string;
  joinedAt: number;
  micOn: boolean;
  camOn: boolean;
  screenSharing: boolean;
}

export interface PeerSummary {
  id: string;
  name: string;
  micOn: boolean;
  camOn: boolean;
  screenSharing: boolean;
}

export interface Room {
  code: string;
  hostId: string | null;
  locked: boolean;
  members: Map<string, RoomMember>;
  emptySince: number | null;
  watch: WatchState | null;
  queue: QueueItem[];
  controllers: Set<string>;
}

export interface WatchHistoryRow {
  url: string;
  started_by: string;
  started_at: string;
}

export interface RoomRepository {
  isReady: () => boolean;
  init: () => Promise<boolean>;
  saveRoom: (code: string) => Promise<void>;
  touchRoom: (code: string) => Promise<void>;
  roomExists: (code: string) => Promise<boolean>;
  addHistory: (code: string, url: string, startedBy: string) => Promise<void>;
  getHistory: (code: string, limit?: number) => Promise<WatchHistoryRow[]>;
  purgeOldRooms: () => Promise<void>;
  close: () => Promise<void>;
}
