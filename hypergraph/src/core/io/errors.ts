/**
 * Thrown by core/io when a project file cannot be loaded or saved. The message is written for the
 * person using the editor (it is shown as-is), `problems` holds the detail lines when there are
 * several.
 */
export class ProjectFileError extends Error {
  readonly problems: string[];

  constructor(message: string, problems: string[] = []) {
    super(message);
    this.name = 'ProjectFileError';
    this.problems = problems;
  }
}
