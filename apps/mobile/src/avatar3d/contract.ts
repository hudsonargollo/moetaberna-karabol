// The seam between the sign-up screens (components/AvatarStudio) and the 3D builder.
// The builder owns the art, the catalogue and the photo suggestion; the screens own
// the steps. The result is saved as a small picture through PATCH /users/me/avatar,
// so the TV board and the queue show it with no change of their own.

/** Choice id -> chosen option id. */
export type AvatarConfig = Record<string, string>;

export type AvatarOption = {
  id: string;
  /** Spanish, as the guest reads it. Also the name a screen reader says. */
  label: string;
  /** '#rrggbb' for colour choices. */
  swatch?: string;
  /** Not offered: shown only when a selfie suggestion picked it. */
  extra?: boolean;
};

export type AvatarChoice = {
  id: string;
  label: string;
  /** Colour dots, or small pictures of the guest's own avatar framed on the head or the body. */
  show: 'color' | 'head' | 'body';
  options: AvatarOption[];
};

/** One tab of the builder. */
export type AvatarSection = { id: string; label: string; choices: AvatarChoice[] };

export type AvatarView = {
  update: (config: AvatarConfig) => void;
  /** 256x256 jpeg or webp data URL under 90,000 characters. Renders, then reads. */
  snapshot: () => string;
  dispose: () => void;
};

export type AvatarThumbnails = {
  picture: (config: AvatarConfig, show: 'head' | 'body') => string;
  dispose: () => void;
};

export type AvatarEngine = {
  sections: AvatarSection[];
  defaultConfig: () => AvatarConfig;
  /** `photo` is a 256px square JPEG data URL. */
  suggest: (photo: string) => Promise<AvatarConfig>;
  /** Throws where WebGL is unavailable; the screen then offers the photo alone. */
  mount: (canvas: HTMLCanvasElement, options: { reducedMotion: boolean }) => AvatarView;
  /** Throws like `mount`; the options then show their names alone. */
  thumbnails: () => AvatarThumbnails;
};
