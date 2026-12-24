import { createLibrary, type DefinedComponent, type Library } from "@openuidev/react-lang";

/**
 * A library of some of base's components and none of its @functions, so that the
 * system prompt stays short for a chat that needs no more. The root comes along.
 */
export function pickComponents(base: Library, names: readonly string[], { add = [] }: { add?: DefinedComponent<any>[] } = {}) {
  const unknown = names.filter((name) => !(name in base.components));
  if (unknown.length) throw new Error(`Not in the library: ${unknown.join(", ")}.`);
  const kept = new Set([...names, ...(base.root ? [base.root] : [])]);
  const removed = Object.keys(base.components).filter((name) => !kept.has(name));
  // extend() also takes the removed ones out of the places that allow them, and
  // throws when a kept component would be left with nothing to hold.
  const picked = base.extend!({ components: { remove: removed } });

  // Some descriptions show another component in use. One that is left out must not be suggested.
  const inUse = removed.length ? new RegExp(`\\b(${removed.join("|")})\\(`) : null;
  const named = removed.length ? new RegExp(`\\b(${removed.join("|")})\\b`) : null;
  const components = Object.values(picked.components).map((component) =>
    inUse?.test(component.description)
      ? { ...component, description: component.description.split(/(?<=\.)\s+/).filter((sentence) => !inUse.test(sentence)).join(" ") }
      : component,
  );
  const takesActions = Object.values(picked.toSpec().components).some((spec) => spec.signature.includes("ActionExpression"));

  return createLibrary({
    root: base.root,
    components: [...components, ...add],
    componentGroups: picked.componentGroups
      ?.filter((group) => group.components.length)
      .map((group) => ({ ...group, notes: group.notes?.filter((note) => !named?.test(note)) })),
    actions: takesActions ? Object.values(picked.actions ?? {}) : [],
  });
}
