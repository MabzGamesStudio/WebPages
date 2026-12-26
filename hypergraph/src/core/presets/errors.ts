/**
 * A preset was asked for something it cannot build (unknown preset, unusable layer list...).
 * The message is written for the person who typed the configuration, so the UI can show it as is.
 */
export class PresetConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PresetConfigError';
  }
}
