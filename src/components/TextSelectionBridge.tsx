import { useEffect, type RefObject } from 'react';
import {
  createAnnotationId,
  mergeLineRects,
  rectFromDomRange,
} from '../lib/geometry';
import { useAnnotationStore } from '../store/useAnnotationStore';
import { useReaderStore } from '../store/useReaderStore';
import type { AnnotationType } from '../types/annotations';
import type { RotationAngle } from '../types/pdf';

interface TextSelectionBridgeProps {
  pageIndex: number;
  pageContainerRef: RefObject<HTMLDivElement | null>;
  textLayerRef: RefObject<HTMLDivElement | null>;
  rotation: RotationAngle;
}

function isMarkupTool(tool: string): tool is Extract<
  AnnotationType,
  'highlight' | 'underline' | 'strikethrough'
> {
  return tool === 'highlight' || tool === 'underline' || tool === 'strikethrough';
}

/**
 * Headless bridge watching text-selection completion on a page's PDF.js `TextLayer`.
 * When `highlight`, `underline`, or `strikethrough` is active, converts the DOM `Range`
 * into merged canonical unrotated [0..1] bands and commits an undoable CREATE command.
 */
export function TextSelectionBridge({
  pageIndex,
  pageContainerRef,
  textLayerRef,
  rotation,
}: TextSelectionBridgeProps) {
  const activeTool = useAnnotationStore((s) => s.activeTool);

  useEffect(() => {
    if (!isMarkupTool(activeTool)) return undefined;

    const textLayerEl = textLayerRef.current;
    const pageEl = pageContainerRef.current;
    if (!textLayerEl || !pageEl) return undefined;

    const handleSelectionComplete = (): void => {
      const docId = useReaderStore.getState().activeDocId;
      if (!docId) return;

      const store = useAnnotationStore.getState();
      if (!isMarkupTool(store.activeTool)) return;

      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) return;

      const range = selection.getRangeAt(0);
      if (range.collapsed) return;

      // Ensure selection actually involves this page's TextLayer.
      if (!range.intersectsNode(textLayerEl)) return;

      const rawRects = rectFromDomRange(range, pageEl, rotation);
      const mergedRects = mergeLineRects(rawRects);
      if (mergedRects.length === 0) return;

      const quoteText = selection.toString().replace(/\s+/g, ' ').trim().slice(0, 600);
      const now = Date.now();
      const toolType = store.activeTool;

      store.createAnnotations([
        {
          id: createAnnotationId(),
          docId,
          pageIndex,
          type: toolType,
          rects: mergedRects,
          color: store.activeColor,
          opacity: toolType === 'highlight' ? store.activeOpacity : Math.max(0.75, store.activeOpacity),
          strokeWidth: toolType === 'highlight' ? 0 : 2,
          quoteText: quoteText || undefined,
          createdAt: now,
          updatedAt: now,
        },
      ]);

      selection.removeAllRanges();
    };

    const handlePointerUp = (): void => {
      // Wait a tick so the browser finalizes the collapsed/expanded selection range cleanly.
      window.setTimeout(handleSelectionComplete, 10);
    };

    textLayerEl.addEventListener('pointerup', handlePointerUp);
    return () => {
      textLayerEl.removeEventListener('pointerup', handlePointerUp);
    };
  }, [activeTool, pageIndex, pageContainerRef, textLayerRef, rotation]);

  return null;
}
