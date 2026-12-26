import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_IMAGE_BYTES, downloadTextFile, pickImageAsDataUri, pickTextFile } from './fileDialog';

/** A minimal DOM: just enough surface for the dialogs, recording what they do. */
class FakeElement {
  tagName: string;
  href = '';
  download = '';
  type = '';
  accept = '';
  style: Record<string, string> = {};
  files: File[] | null = null;
  clicked = 0;
  removed = false;
  private handlers = new Map<string, Array<() => void>>();
  /** What a "user" does when the element is clicked; set by each test. */
  onClick: (el: FakeElement) => void = () => {};

  constructor(tagName: string) {
    this.tagName = tagName;
  }
  addEventListener(name: string, handler: () => void): void {
    this.handlers.set(name, [...(this.handlers.get(name) ?? []), handler]);
  }
  fire(name: string): void {
    for (const handler of this.handlers.get(name) ?? []) handler();
  }
  click(): void {
    this.clicked += 1;
    this.onClick(this);
  }
  remove(): void {
    this.removed = true;
  }
}

let created: FakeElement[];
let appended: FakeElement[];
let nextClick: (el: FakeElement) => void;

beforeEach(() => {
  created = [];
  appended = [];
  nextClick = () => {};
  vi.stubGlobal('document', {
    createElement: (tag: string) => {
      const el = new FakeElement(tag);
      el.onClick = (self) => nextClick(self);
      created.push(el);
      return el;
    },
    body: { appendChild: (el: FakeElement) => appended.push(el) },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('downloadTextFile', () => {
  it('clicks a hidden link to a blob that holds the text, then cleans up', async () => {
    vi.useFakeTimers();
    let blob: Blob | undefined;
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => {
      blob = b as Blob;
      return 'blob:test-url';
    });
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    downloadTextFile('graph.hypergraph.json', '{"a":"é"}');

    const link = created[0];
    expect(link.tagName).toBe('a');
    expect(link.href).toBe('blob:test-url');
    expect(link.download).toBe('graph.hypergraph.json');
    expect(link.style.display).toBe('none');
    expect(appended).toEqual([link]);
    expect(link.clicked).toBe(1);
    expect(link.removed).toBe(true);
    expect(create).toHaveBeenCalledTimes(1);
    expect(blob?.type).toBe('application/json;charset=utf-8');
    expect(await blob?.text()).toBe('{"a":"é"}');

    expect(revoke).not.toHaveBeenCalled(); // slow browsers still need the URL
    vi.advanceTimersByTime(999);
    expect(revoke).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(revoke).toHaveBeenCalledWith('blob:test-url');
  });

  it('uses the given mime type', () => {
    let blob: Blob | undefined;
    vi.spyOn(URL, 'createObjectURL').mockImplementation((b) => ((blob = b as Blob), 'blob:x'));
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    downloadTextFile('a.csv', 'x', 'text/csv');
    expect(blob?.type).toBe('text/csv;charset=utf-8');
  });
});

describe('pickTextFile', () => {
  it('opens a file input restricted to the accepted types and reads the chosen file', async () => {
    nextClick = (input) => {
      input.files = [new File(['{"hello":1}'], 'project.json')];
      input.fire('change');
    };
    const result = await pickTextFile('.json');
    const input = created[0];
    expect(input.tagName).toBe('input');
    expect(input.type).toBe('file');
    expect(input.accept).toBe('.json');
    expect(input.clicked).toBe(1);
    expect(result).toEqual({ name: 'project.json', text: '{"hello":1}' });
  });

  it('resolves null when the dialog is cancelled', async () => {
    nextClick = (input) => input.fire('cancel');
    expect(await pickTextFile('.json')).toBeNull();
  });

  it('resolves null when the change event carries no file', async () => {
    nextClick = (input) => {
      input.files = [];
      input.fire('change');
    };
    expect(await pickTextFile('.json')).toBeNull();
    nextClick = (input) => {
      input.files = null;
      input.fire('change');
    };
    expect(await pickTextFile('.json')).toBeNull();
  });

  it('keeps unicode and large text intact', async () => {
    const text = `${'ä'.repeat(10_000)}\n{"x":"😀"}`;
    nextClick = (input) => {
      input.files = [new File([text], 'big.json')];
      input.fire('change');
    };
    expect((await pickTextFile('.json'))?.text).toBe(text);
  });
});

describe('pickImageAsDataUri', () => {
  class FakeReader {
    static result = 'data:image/png;base64,AAAA';
    static fail = false;
    static seen: File[] = [];
    result: string | null = null;
    private handlers = new Map<string, () => void>();
    addEventListener(name: string, handler: () => void): void {
      this.handlers.set(name, handler);
    }
    readAsDataURL(file: File): void {
      FakeReader.seen.push(file);
      queueMicrotask(() => {
        if (FakeReader.fail) this.handlers.get('error')?.();
        else {
          this.result = FakeReader.result;
          this.handlers.get('load')?.();
        }
      });
    }
  }

  beforeEach(() => {
    FakeReader.fail = false;
    FakeReader.seen = [];
    vi.stubGlobal('FileReader', FakeReader);
  });

  const choose = (file: File | null) => {
    nextClick = (input) => {
      if (file === null) return input.fire('cancel');
      input.files = [file];
      input.fire('change');
    };
  };

  it('asks for images and resolves with the data URI', async () => {
    const file = new File(['x'], 'pic.png', { type: 'image/png' });
    choose(file);
    expect(await pickImageAsDataUri()).toBe('data:image/png;base64,AAAA');
    expect(created[0].accept).toBe('image/*');
    expect(FakeReader.seen).toEqual([file]);
  });

  it('resolves null when cancelled', async () => {
    choose(null);
    expect(await pickImageAsDataUri()).toBeNull();
    expect(FakeReader.seen).toEqual([]);
  });

  it('accepts a file of exactly the limit, rejects one byte more with a readable message', async () => {
    const atLimit = new File(['x'], 'ok.png');
    Object.defineProperty(atLimit, 'size', { value: MAX_IMAGE_BYTES });
    choose(atLimit);
    await expect(pickImageAsDataUri()).resolves.toBe('data:image/png;base64,AAAA');

    const tooBig = new File(['x'], 'huge.png');
    Object.defineProperty(tooBig, 'size', { value: MAX_IMAGE_BYTES + 1 });
    choose(tooBig);
    await expect(pickImageAsDataUri()).rejects.toThrow('"huge.png" is larger than 4 MB. Use a smaller image: it is stored inside the project file.');
  });

  it('rejects when the file cannot be read', async () => {
    FakeReader.fail = true;
    choose(new File(['x'], 'broken.png'));
    await expect(pickImageAsDataUri()).rejects.toThrow('Could not read "broken.png".');
  });
});
