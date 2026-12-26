// The seam between the sign-up screens (components/AvatarStudio) and the 3D builder.
// The builder owns the art, the catalogue and the photo suggestion; the screens own
// the steps. The result is saved as a small picture through PATCH /users/me/avatar,
// so the TV board and the queue show it with no change of their own.

/** Category id -> chosen option id, or ids for a `multi` category. */
export type AvatarConfig = Record<string, string | string[]>;

export type AvatarOption = { id: string; label: string; /** '#rrggbb' for colour choices. */ swatch?: string };

export type AvatarCategory = {
  id: string;
  /** Spanish, as the guest reads it. */
  label: string;
  /** Several options at once (accessories). */
  multi?: boolean;
  options: AvatarOption[];
};

export type AvatarView = {
  update: (config: AvatarConfig) => void;
  /** 256x256 jpeg or webp data URL under 90,000 characters. Renders, then reads. */
  snapshot: () => string;
  dispose: () => void;
};

export type AvatarEngine = {
  categories: AvatarCategory[];
  defaultConfig: () => AvatarConfig;
  /** `photo` is a 256px square JPEG data URL. */
  suggest: (photo: string) => Promise<AvatarConfig>;
  /** Throws where WebGL is unavailable; the screen then offers the photo alone. */
  mount: (canvas: HTMLCanvasElement, options: { reducedMotion: boolean }) => AvatarView;
};
