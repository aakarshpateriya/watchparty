import { SERVER_URL } from "../config";
import type { MediaPreferences, PeerStats } from "../types/room";

export const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }],
};

export async function fetchRtcConfig(): Promise<RTCConfiguration> {
  try {
    const response = await fetch(`${SERVER_URL}/api/ice`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) return DEFAULT_RTC_CONFIG;
    const data = (await response.json()) as { iceServers?: RTCIceServer[] };
    return data.iceServers?.length ? { iceServers: data.iceServers } : DEFAULT_RTC_CONFIG;
  } catch {
    return DEFAULT_RTC_CONFIG;
  }
}

export async function acquireLocalMedia(prefs?: MediaPreferences): Promise<MediaStream | null> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      "Camera and microphone access requires HTTPS (or localhost). Open the app via localhost or an https link."
    );
  }

  const videoConstraint: boolean | MediaTrackConstraints = prefs?.videoDeviceId
    ? {
        deviceId: { exact: prefs.videoDeviceId },
        width: { ideal: 1280 },
        height: { ideal: 720 },
        frameRate: { ideal: 30 },
      }
    : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } };

  const audioConstraint: boolean | MediaTrackConstraints = prefs?.audioDeviceId
    ? {
        deviceId: { exact: prefs.audioDeviceId },
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      }
    : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: videoConstraint,
      audio: audioConstraint,
    });
  } catch (err) {
    const name = err instanceof DOMException ? err.name : "";
    if (name === "NotAllowedError" || name === "PermissionDeniedError") {
      throw err;
    }

    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraint });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint });
      } catch {
        return null;
      }
    }
  }

  if (prefs) {
    stream.getAudioTracks().forEach((t) => {
      t.enabled = prefs.micOn;
    });
    stream.getVideoTracks().forEach((t) => {
      t.enabled = prefs.camOn;
    });
  }

  return stream;
}

export function applySenderQuality(pcs: Map<string, RTCPeerConnection>, watching: boolean): void {
  pcs.forEach((pc) => {
    pc.getSenders().forEach((sender) => {
      if (!sender.track) return;
      try {
        const params = sender.getParameters();
        if (!params.encodings?.length) params.encodings = [{}];
        const enc = params.encodings[0];
        if (sender.track.kind === "video") {
          enc.maxBitrate = watching ? 150_000 : 1_200_000;
          enc.maxFramerate = watching ? 15 : 30;
          enc.scaleResolutionDownBy = watching ? 2 : 1;
          enc.priority = watching ? "low" : "medium";
          enc.networkPriority = watching ? "low" : "medium";
        } else {
          enc.priority = "high";
          enc.networkPriority = "high";
        }
        void sender.setParameters(params).catch(() => {});
      } catch {
        // Browser does not support sender parameter tuning
      }
    });
  });
}

export function applyWatchStreamQuality(pc: RTCPeerConnection): void {
  pc.getSenders().forEach((sender) => {
    if (!sender.track) return;
    try {
      const params = sender.getParameters();
      if (!params.encodings?.length) params.encodings = [{}];
      const enc = params.encodings[0];
      if (sender.track.kind === "video") {
        sender.track.contentHint = "motion";
        enc.maxBitrate = 2_500_000;
        enc.maxFramerate = 30;
        enc.priority = "high";
        enc.networkPriority = "high";
        params.degradationPreference = "maintain-framerate";
      } else {
        enc.maxBitrate = 128_000;
        enc.priority = "high";
        enc.networkPriority = "high";
      }
      void sender.setParameters(params).catch(() => {});
    } catch {
      // Browser does not support sender parameter tuning
    }
  });
}

export async function collectPeerStats(
  pcs: Map<string, RTCPeerConnection>
): Promise<Record<string, PeerStats>> {
  const result: Record<string, PeerStats> = {};

  await Promise.all(
    [...pcs.entries()].map(async ([peerId, pc]) => {
      try {
        const stats = await pc.getStats();
        let connectionType: PeerStats["connectionType"] = "unknown";
        let rttMs: number | null = null;
        let selectedLocalId: string | null = null;

        stats.forEach((report) => {
          if (
            report.type === "candidate-pair" &&
            (report as RTCIceCandidatePairStats).state === "succeeded"
          ) {
            const pair = report as RTCIceCandidatePairStats;
            if (typeof pair.currentRoundTripTime === "number") {
              rttMs = Math.round(pair.currentRoundTripTime * 1000);
            }
            selectedLocalId = pair.localCandidateId ?? null;
          }
        });

        if (selectedLocalId) {
          const localCandidate = stats.get(selectedLocalId) as { candidateType?: string } | undefined;
          if (localCandidate?.candidateType === "relay") connectionType = "relay";
          else if (localCandidate?.candidateType) connectionType = "p2p";
        }

        result[peerId] = { connectionType, rttMs };
      } catch {
        result[peerId] = { connectionType: "unknown", rttMs: null };
      }
    })
  );

  return result;
}
