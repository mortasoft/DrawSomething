type AudioSessionNavigator = Navigator & {
  audioSession?: { type: string };
};

const silentBuffers = new WeakMap<AudioContext, AudioBuffer>();
const unlockedContexts = new WeakSet<AudioContext>();

/**
 * Configures the iOS audio session as playback when supported (iOS 17+),
 * helping Web Audio ignore the hardware silent switch and behave like media.
 */
export function configureIOSAudioSession(): void {
  if (typeof navigator === 'undefined') return;
  try {
    const nav = navigator as AudioSessionNavigator;
    if (nav.audioSession) {
      nav.audioSession.type = 'playback';
    }
  } catch {
    // Audio Session API unavailable or blocked
  }
}

function playSilentUnlockBuffer(ctx: AudioContext): void {
  try {
    let buffer = silentBuffers.get(ctx);
    if (!buffer) {
      buffer = ctx.createBuffer(1, 1, 22050);
      silentBuffers.set(ctx, buffer);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);
    source.start(0);
  } catch {
    // Ignore unlock buffer failures
  }
}

/**
 * Must be invoked from a user gesture (touch/click/key) on iOS. Plays a
 * near-silent buffer to satisfy Safari's autoplay policy and resumes the
 * context, including recovery from iOS "interrupted" states.
 */
export function unlockAudioContext(ctx: AudioContext): Promise<void> {
  configureIOSAudioSession();
  const state = ctx.state as string;
  if (state === 'running' && unlockedContexts.has(ctx)) {
    return Promise.resolve();
  }
  playSilentUnlockBuffer(ctx);
  if (state === 'suspended' || state === 'interrupted') {
    return ctx
      .resume()
      .then(() => {
        if (ctx.state === 'running') unlockedContexts.add(ctx);
      })
      .catch(() => {});
  }
  if (state === 'running') {
    unlockedContexts.add(ctx);
  }
  return Promise.resolve();
}
