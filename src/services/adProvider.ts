declare global {
  interface Window {
    adBreak?: (config: {
      type: 'reward';
      name: string;
      beforeReward?: (showAdFn: () => void) => void;
      adViewed?: () => void;
      adDismissed?: () => void;
      adBreakDone?: (placementInfo: { breakStatus: string }) => void;
    }) => void;
    aiptag?: {
      adplayer?: {
        startRewardedAd?: (cb: { onComplete?: () => void; onDismiss?: () => void }) => void;
      };
    };
  }
}

export type RewardPlacement = 'revive' | 'radar';

export interface RewardedAdResult {
  mode: 'adsense_h5' | 'adinplay' | 'demo';
  completed: boolean;
}

export function detectAdNetwork(): 'adsense_h5' | 'adinplay' | 'demo' {
  if (typeof window !== 'undefined') {
    if (typeof window.adBreak === 'function') return 'adsense_h5';
    if (typeof window.aiptag?.adplayer?.startRewardedAd === 'function') return 'adinplay';
  }
  return 'demo';
}

export async function runLiveRewardedAd(
  placement: RewardPlacement,
): Promise<RewardedAdResult | null> {
  const network = detectAdNetwork();

  if (network === 'adsense_h5' && typeof window.adBreak === 'function') {
    return new Promise((resolve) => {
      let settled = false;
      const done = (completed: boolean) => {
        if (settled) return;
        settled = true;
        resolve({ mode: 'adsense_h5', completed });
      };
      window.adBreak?.({
        type: 'reward',
        name: placement,
        beforeReward: (showAdFn) => showAdFn(),
        adViewed: () => done(true),
        adDismissed: () => done(false),
        adBreakDone: () => done(false),
      });
    });
  }

  if (network === 'adinplay' && window.aiptag?.adplayer?.startRewardedAd) {
    return new Promise((resolve) => {
      window.aiptag?.adplayer?.startRewardedAd?.({
        onComplete: () => resolve({ mode: 'adinplay', completed: true }),
        onDismiss: () => resolve({ mode: 'adinplay', completed: false }),
      });
    });
  }

  // Return null so UI shows the built-in interactive 5s Rewarded Video demo overlay
  return null;
}
