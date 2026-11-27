import { useCallback, useMemo, useState } from "react";
import type { BoardMarker, EngineArrow } from "@/types/Engine";
import type { TreeNode } from "@/features/analysis/types/tree";

type BoardAnnotations = { arrows: EngineArrow[]; markers: BoardMarker[] };

const EMPTY_ANNOTATIONS: BoardAnnotations = { arrows: [], markers: [] };

/** Keeps board annotations and move animation state tied to the current node. */
export function useBoardInteraction(
  currentNode: TreeNode | null,
  makeMove: (from: string, to: string, promotion?: string) => void,
) {
  const [moveAnimationId, setMoveAnimationId] = useState(0);
  const positionKey = `${currentNode?.id ?? ""}:${currentNode?.fen ?? ""}`;
  const [annotationState, setAnnotationState] = useState({
    positionKey,
    annotations: EMPTY_ANNOTATIONS,
  });

  // Polling and engine updates do not change the displayed position. Clear
  // only on navigation, including when returning to a previously visited node.
  if (annotationState.positionKey !== positionKey) {
    setAnnotationState({ positionKey, annotations: EMPTY_ANNOTATIONS });
  }

  /** Records a played move and advances the board animation sequence. */
  const onMove = useCallback((from: string, to: string, promotion?: string) => {
    setMoveAnimationId(value => value + 1);
    makeMove(from, to, promotion);
  }, [makeMove]);

  /** Saves arrows and markers only for the currently displayed position. */
  const onAnnotationsChange = useCallback((next: BoardAnnotations) => {
    setAnnotationState({ positionKey, annotations: next });
  }, [positionKey]);

  const currentAnnotations = useMemo(
    () => annotationState.positionKey === positionKey
      ? annotationState.annotations
      : EMPTY_ANNOTATIONS,
    [annotationState, positionKey],
  );

  return { moveAnimationId, currentAnnotations, onMove, onAnnotationsChange };
}
