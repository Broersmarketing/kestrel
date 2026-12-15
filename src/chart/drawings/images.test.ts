import { drawingImage, hasPicture, imageRatio, isPictureId, pictureId, setPictureSource } from './images';

/** Stands in for the browser's Image: it "decodes" on the next task. */
class FakeImage {
  static created = 0;
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  naturalWidth = 0;
  naturalHeight = 0;
  private value = '';
  constructor() {
    FakeImage.created += 1;
  }
  set src(next: string) {
    this.value = next;
    setTimeout(() => {
      if (next.includes('broken')) {
        this.onerror?.();
        return;
      }
      this.naturalWidth = 400;
      this.naturalHeight = 300;
      this.onload?.();
    }, 0);
  }
  get src(): string {
    return this.value;
  }
}

const decoded = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 5));

beforeEach(() => {
  FakeImage.created = 0;
  vi.stubGlobal('Image', FakeImage);
});

afterEach(() => {
  setPictureSource(() => null);
  vi.unstubAllGlobals();
});

describe('picture ids', () => {
  it('gives the same picture the same id and tells ids from anything else', () => {
    const id = pictureId('data:image/png;base64,AAAA');
    expect(id).toBe(pictureId('data:image/png;base64,AAAA'));
    expect(id).not.toBe(pictureId('data:image/png;base64,AAAB'));
    expect(isPictureId(id)).toBe(true);
    expect(isPictureId('data:image/png;base64,AAAA')).toBe(false);
    expect(isPictureId('pic-123')).toBe(false);
    expect(isPictureId(undefined)).toBe(false);
  });
});

describe('decoded pictures', () => {
  it('hands a picture out once it has loaded, and says when', async () => {
    setPictureSource((id) => `data:${id}`);
    let ready = 0;
    expect(hasPicture('a')).toBe(true);
    expect(drawingImage('a', () => (ready += 1))).toBeNull();
    expect(imageRatio('a')).toBeNull();
    await decoded();
    expect(ready).toBe(1);
    expect(drawingImage('a')).not.toBeNull();
    expect(imageRatio('a')).toBe(0.75);
    expect(FakeImage.created).toBe(1);
  });

  it('has nothing for a picture that is not kept or cannot be decoded', async () => {
    setPictureSource((id) => (id === 'gone' ? null : `data:${id}`));
    expect(hasPicture('gone')).toBe(false);
    expect(hasPicture(undefined)).toBe(false);
    expect(drawingImage('gone')).toBeNull();
    expect(drawingImage('broken')).toBeNull();
    await decoded();
    expect(drawingImage('broken')).toBeNull();
    expect(FakeImage.created).toBe(1);
  });

  it('keeps every picture of a full chart decoded from one paint to the next', async () => {
    setPictureSource((id) => `data:${id}`);
    // As many pictures as a chart holds drawings: each paint asks for all of them, in order.
    const ids = Array.from({ length: 200 }, (_, i) => `full-${i}`);
    let repaints = 0;
    const paint = (): number => ids.filter((id) => drawingImage(id, () => (repaints += 1)) !== null).length;
    expect(paint()).toBe(0);
    await decoded();
    expect(paint()).toBe(200);
    expect(paint()).toBe(200);
    await decoded();
    // Nothing was pushed out and decoded again, so nothing asks for another paint.
    expect(FakeImage.created).toBe(200);
    expect(repaints).toBe(200);
  });
});
