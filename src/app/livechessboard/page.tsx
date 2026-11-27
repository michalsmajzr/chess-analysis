"use client";

import { useEffect, useState } from "react";
import { flushSync } from "react-dom";
import { LiveChessgroundView } from "@/components/broadcast/livechessground/LiveChessgroundView";
import { broadcastClient } from "@/websocket/broadcastClient";
import type { ObsBoardData } from "@/types/Obs";

export default function LiveChessgroundPage() {
  const [data, setData] = useState<ObsBoardData | null>(null);

  useEffect(
    () => broadcastClient.subscribeBoard(next => {
      // Render the incoming OBS state before the next browser paint.
      flushSync(() => {
        setData(next);
      });
    }),
    [],
  );

  return <LiveChessgroundView data={data} />;
}
