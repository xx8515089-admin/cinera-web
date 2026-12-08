"use client";

import { useEffect, useRef, useState } from "react";
import { translate } from "../lib/messages";

export default function TransientNotice({ message }: { message: string }) {
  return <NoticeText key={message} text={translate(message)} />;
}

function NoticeText({ text }: { text: string }) {
  const element = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    element.current?.showPopover?.();
    const timer = window.setTimeout(() => setVisible(false), 2200);
    return () => window.clearTimeout(timer);
  }, []);
  return visible ? <div ref={element} className="codeSentNotice" popover="manual" role="status">{text}</div> : null;
}
