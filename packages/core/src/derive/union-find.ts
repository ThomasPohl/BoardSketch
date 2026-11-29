/** Disjoint-set forest with path halving and union by size. */
export class UnionFind {
  private readonly parent: Int32Array;
  private readonly size: Int32Array;

  constructor(n: number) {
    this.parent = new Int32Array(n);
    this.size = new Int32Array(n).fill(1);
    for (let i = 0; i < n; i++) {
      this.parent[i] = i;
    }
  }

  find(x: number): number {
    const parent = this.parent;
    let i = x;
    // Typed arrays always return a number for in-range indices.
    while (parent[i] !== i) {
      const grandparent = parent[parent[i] as number] as number;
      parent[i] = grandparent;
      i = grandparent;
    }
    return i;
  }

  union(a: number, b: number): void {
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) {
      return;
    }
    if ((this.size[ra] as number) < (this.size[rb] as number)) {
      [ra, rb] = [rb, ra];
    }
    this.parent[rb] = ra;
    this.size[ra] = (this.size[ra] as number) + (this.size[rb] as number);
  }

  connected(a: number, b: number): boolean {
    return this.find(a) === this.find(b);
  }
}
