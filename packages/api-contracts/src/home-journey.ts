export type JourneyPoint = { latitude: number; longitude: number };

export type HomeJourney = {
  jobId: string;
  title: string;
  // A trip may be announced before GPS is available, or without sharing it.
  position: {
    contractor: JourneyPoint;
    destination: JourneyPoint;
    etaMinutes: number | null;
    expiresAt: number;
  } | null;
};
