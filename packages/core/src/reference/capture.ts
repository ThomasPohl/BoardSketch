import type { DerivedModel } from '../model/derived';
import type { BoardDocument } from '../model/document';
import type { ReferenceComponent, ReferenceNet, ReferenceNetlist } from '../model/reference';
import { extractNetlist } from '../schematic/netlist';

/**
 * The circuit of the board as a reference netlist, to rework a finished
 * layout (routing, placement) and see at any time whether it is still the
 * same circuit. Components keep their board id, so renaming them is not a
 * difference; values are kept, so changing one is.
 *
 * Every pin is in exactly one net: pins without a partner get a net of their
 * own (named after the pin, e.g. "R1.2"), so connecting them later shows up
 * as a short.
 */
export function referenceFromBoard(
  doc: BoardDocument,
  derived: DerivedModel,
  capturedAt: string,
): ReferenceNetlist {
  const netlist = extractNetlist(doc, derived);
  const designator = new Map(doc.components.map((c) => [c.id, c.designator]));
  const node = (n: { readonly componentId: string; readonly pinId: string }) => ({
    ref: designator.get(n.componentId) ?? n.componentId,
    pin: n.pinId,
  });
  const components = doc.components.map(
    (c): ReferenceComponent => ({
      ref: c.designator,
      id: c.id,
      ...(c.value ? { value: c.value } : {}),
      footprint: c.footprint,
    }),
  );
  const names = new Set(netlist.nets.map((n) => n.name));
  const single = netlist.unconnected.map((n): ReferenceNet => {
    const x = node(n);
    let name = `${x.ref}.${x.pin}`;
    for (let i = 2; names.has(name); i++) {
      name = `${x.ref}.${x.pin}_${i}`;
    }
    names.add(name);
    return { name, nodes: [x] };
  });
  const nets = [
    ...netlist.nets.map((n): ReferenceNet => ({ name: n.name, nodes: n.nodes.map(node) })),
    ...single,
  ];
  return { capturedAt, components, nets };
}
