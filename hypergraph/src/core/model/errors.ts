/** Thrown by model mutations when an invariant would be violated (bad id, dangling endpoint...). */
export class ModelError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelError';
  }
}

/** The project's "Max nodes" setting would be exceeded. The message is written for the person. */
export class NodeLimitError extends ModelError {
  constructor(message: string) {
    super(message);
    this.name = 'NodeLimitError';
  }
}
