export interface Peer {
  id: string;
  name: string;
  stream: MediaStream | null;
  micOn: boolean;
  camOn: boolean;
  screenSharing: boolean;
}

export interface PeerStats {
  connectionType: "p2p" | "relay" | "unknown";
  rttMs: number | null;
}

export interface WatchState {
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

export interface ReactionEvent {
  id: string;
  senderName: string;
  emoji: string;
}

export interface WatchHistoryItem {
  url: string;
  started_by: string;
  started_at: string;
}

export interface MediaPreferences {
  audioDeviceId?: string;
  videoDeviceId?: string;
  micOn: boolean;
  camOn: boolean;
}

export type RoomStatus = "joining" | "joined" | "reconnecting" | "error";

export interface RoomJoinPeer {
  id: string;
  name: string;
  micOn: boolean;
  camOn: boolean;
  screenSharing: boolean;
}

export type RoomJoinResponse =
  | {
      ok: true;
      selfId: string;
      hostId: string | null;
      locked: boolean;
      peers: RoomJoinPeer[];
      watch: WatchState | null;
      queue: QueueItem[];
      controllers: string[];
    }
  | {
      ok: false;
      error: string;
    };
