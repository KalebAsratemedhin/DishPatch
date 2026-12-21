'use client';

import { GripVertical } from 'lucide-react';
import { Reorder, useDragControls } from 'motion/react';
import { useRef, useState, type ReactNode } from 'react';
import { cn } from '@dishpatch/ui/lib/utils';

/**
 * A vertical list reordered by dragging a handle. The order is local while dragging and is
 * committed once, on drop; `onReorder` should update the source (optimistically) so the list
 * doesn't jump back.
 */
export function SortableList<T extends { id: string }>({
  items,
  onReorder,
  disabled,
  className,
  children,
}: {
  items: T[];
  onReorder: (ids: string[]) => void;
  disabled?: boolean;
  className?: string;
  children: (item: T, handle: ReactNode) => ReactNode;
}) {
  const [order, setOrder] = useState<string[] | null>(null);
  const latest = useRef<string[] | null>(null);
  const byId = new Map(items.map((item) => [item.id, item]));
  const original = items.map((item) => item.id);
  // A local order only applies while it names exactly the current items.
  const ids =
    order && order.length === original.length && order.every((id) => byId.has(id))
      ? order
      : original;

  function drop() {
    const next = latest.current;
    latest.current = null;
    setOrder(null);
    if (next && next.some((id, i) => id !== original[i])) onReorder(next);
  }

  return (
    <Reorder.Group
      as="ul"
      axis="y"
      values={ids}
      onReorder={(next: string[]) => {
        latest.current = next;
        setOrder(next);
      }}
      className={className}
    >
      {ids.map((id) => (
        <SortableRow key={id} value={id} disabled={disabled} onDrop={drop}>
          {(handle) => children(byId.get(id)!, handle)}
        </SortableRow>
      ))}
    </Reorder.Group>
  );
}

function SortableRow({
  value,
  disabled,
  onDrop,
  children,
}: {
  value: string;
  disabled?: boolean;
  onDrop: () => void;
  children: (handle: ReactNode) => ReactNode;
}) {
  const controls = useDragControls();
  const handle = disabled ? null : (
    <button
      type="button"
      aria-label="Drag to reorder"
      onPointerDown={(event) => {
        event.preventDefault();
        controls.start(event);
      }}
      className="flex size-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-lg text-muted-foreground/60 transition-colors hover:bg-muted hover:text-foreground active:cursor-grabbing"
    >
      <GripVertical className="size-4" />
    </button>
  );
  return (
    <Reorder.Item
      as="li"
      value={value}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      className={cn('relative list-none')}
      whileDrag={{ zIndex: 20, scale: 1.01, boxShadow: '0 18px 40px -18px rgb(43 27 20 / 0.45)' }}
      style={{ borderRadius: 16 }}
    >
      {children(handle)}
    </Reorder.Item>
  );
}
