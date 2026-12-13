/**
 * Scrolling through more rows than a browser can lay out.
 *
 * Browsers limit how tall an element can be. A million 28px rows is 28 million
 * pixels, which is over the limit in some of them. So the scrollbar covers at most
 * MAX_HEIGHT, and `position`, the real place in the full list, is kept here.
 *
 *   small movements   wheel, touch: move `position` by the same number of pixels
 *   large movements   dragging the scrollbar: jump to the same proportion
 *
 * Small movements push the scrollbar slightly out of step with `position`.
 * `settledTop` says where to put it back once scrolling stops.
 */
export const MAX_HEIGHT = 8_000_000;

export class ScrollMap {
  position = 0;
  private top = 0;
  private fullRange = 0; // how far `position` can go
  private barRange = 0; // how far the scrollbar can go
  private viewport = 0;
  /** How tall to make the element the scrollbar belongs to. */
  height = 0;

  resize(rows: number, rowHeight: number, viewport: number): void {
    const full = rows * rowHeight;
    this.viewport = viewport;
    this.height = Math.min(full, MAX_HEIGHT);
    this.fullRange = Math.max(0, full - viewport);
    this.barRange = Math.max(0, this.height - viewport);
    this.position = this.clamp(this.position);
  }

  /** The browser scrolled. Work out where that leaves us. */
  scrolled(top: number): void {
    const moved = top - this.top;
    this.top = top;
    const scaled = this.fullRange > this.barRange;
    if (scaled && Math.abs(moved) < 1) {
      return; // the browser rounding a value we set
    } else if (scaled && Math.abs(moved) <= this.viewport) {
      this.position = this.clamp(this.position + moved);
    } else {
      this.position = this.barRange > 0 ? this.clamp((top / this.barRange) * this.fullRange) : 0;
    }
  }

  /** Go to a position from code, such as a key press. Returns the new scrollTop. */
  moveTo(position: number): number {
    this.position = this.clamp(position);
    return this.settledTop();
  }

  /** Where the scrollbar belongs for the current position. */
  settledTop(): number {
    this.top = this.fullRange > 0 ? (this.position / this.fullRange) * this.barRange : 0;
    return this.top;
  }

  private clamp(position: number): number {
    return Math.min(Math.max(position, 0), this.fullRange);
  }
}
