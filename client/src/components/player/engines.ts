export interface PlayerEngine {
  play: () => Promise<void> | void;
  pause: () => void;
  seek: (time: number) => void;
  getTime: () => number;
  getDuration: () => number;
  isPlaying: () => boolean;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  setRate: (rate: number) => void;
  getRate: () => number;
  requestPiP?: () => Promise<void>;
}

export function makeVideoEngine(video: HTMLVideoElement, isLiveStream = false): PlayerEngine {
  return {
    play: () => video.play(),
    pause: () => {
      if (!isLiveStream) video.pause();
    },
    seek: (time) => {
      if (!isLiveStream) video.currentTime = time;
    },
    getTime: () => video.currentTime || 0,
    getDuration: () => (isLiveStream || !Number.isFinite(video.duration) ? 0 : video.duration),
    isPlaying: () => !video.paused && !video.ended,
    setVolume: (vol) => {
      video.volume = vol;
    },
    setMuted: (muted) => {
      video.muted = muted;
    },
    setRate: (rate) => {
      if (!isLiveStream) video.playbackRate = rate;
    },
    getRate: () => video.playbackRate || 1,
    requestPiP: async () => {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (document.pictureInPictureEnabled && video.requestPictureInPicture) {
        await video.requestPictureInPicture();
      }
    },
  };
}
