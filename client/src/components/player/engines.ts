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

export function makeVideoEngine(video: HTMLVideoElement): PlayerEngine {
  return {
    play: () => video.play(),
    pause: () => video.pause(),
    seek: (time) => {
      video.currentTime = time;
    },
    getTime: () => video.currentTime || 0,
    getDuration: () => (Number.isFinite(video.duration) ? video.duration : 0),
    isPlaying: () => !video.paused && !video.ended,
    setVolume: (vol) => {
      video.volume = vol;
    },
    setMuted: (muted) => {
      video.muted = muted;
    },
    setRate: (rate) => {
      video.playbackRate = rate;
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
