"use client";

import { useCallback, useSyncExternalStore } from "react";
import { stockfishEvalbarClient } from "@/websocket/stockfishEvalbarClient";
import { useSmoothEval } from "@/stockfish/useSmoothEval";

/** Hook for retrieving remote Stockfish evaluations for a given game and FEN. */
export function useRemoteStockfish(gameId: string, fen: string) {
  const evaluation = useSyncExternalStore(
    useCallback(
      (notify) => stockfishEvalbarClient.subscribe(gameId, fen, notify),
      [gameId, fen],
    ),
    useCallback(() => stockfishEvalbarClient.getEvaluation(gameId), [gameId]),
    () => undefined,
  );
  const evalScore = useSmoothEval(evaluation?.score ?? 0, 0.06);


  return {
    evalScore,
    rawEvalScore: evaluation?.score ?? 0,
    mate: evaluation?.mate,
    depth: evaluation?.depth,
  };
}
