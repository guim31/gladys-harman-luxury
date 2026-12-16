// -----------------------------------------------------------------------------
// Scene actions (manifest `scene_actions`, Gladys 5.1+). Keys are frozen once
// published. The fields arrive resolved and validated by the core; a thrown
// error fails the action only, its message goes to the Gladys logs.
// -----------------------------------------------------------------------------

export const SCENE_ACTIONS = {
  /**
   * Bring the volume to a level gradually: a wake-up that starts low, a
   * bedtime fade out. Gladys itself only sets a volume at once.
   */
  fade_volume: async (hub, { device, volume, duration }) => {
    await hub.fadeVolume(hub.playerOf(device), volume, duration ?? 0);
  },
};
