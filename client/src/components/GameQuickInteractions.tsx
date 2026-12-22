import React, { useEffect, useRef, useState } from 'react';
import { MessageCircle, SmilePlus } from 'lucide-react';
import {
  ChatMessage,
  PlayerAvatar,
  QUICK_MESSAGES,
  QUICK_REACTION_EMOJIS,
  QuickReactionEmoji,
} from '@drawsomething/shared';
import { socket } from '../socket';
import { FloatingReactions } from './FloatingReactions';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';
import { Presence } from './Presence';

interface GameQuickInteractionsProps {
  onSendReaction: (emoji: QuickReactionEmoji) => void;
  onSendMessage: (messageId: string) => void;
}

interface ChatBubble {
  id: string;
  nickname: string;
  avatarColor: string;
  avatar?: PlayerAvatar;
  text: string;
}

const GAME_MESSAGES = QUICK_MESSAGES.filter((m) => m.contexts.includes('game'));

export const GameQuickInteractions: React.FC<GameQuickInteractionsProps> = ({
  onSendReaction,
  onSendMessage,
}) => {
  const [open, setOpen] = useState(false);
  const [bubbles, setBubbles] = useState<ChatBubble[]>([]);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const bubbleTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map()
  );

  useEffect(() => {
    const handleChat = (message: ChatMessage) => {
      if (!message?.id || !message.text) return;
      const bubble: ChatBubble = {
        id: message.id,
        nickname: message.nickname,
        avatarColor: message.avatarColor,
        avatar: message.avatar,
        text: message.text,
      };
      setBubbles((prev) => [...prev.slice(-2), bubble]);
      const timer = setTimeout(() => {
        setBubbles((prev) => prev.filter((b) => b.id !== bubble.id));
        bubbleTimersRef.current.delete(bubble.id);
      }, 4200);
      bubbleTimersRef.current.set(bubble.id, timer);
    };

    socket.on('chat:received', handleChat);
    const timers = bubbleTimersRef.current;
    return () => {
      socket.off('chat:received', handleChat);
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: PointerEvent) => {
      if (
        menuRef.current &&
        event.target instanceof Node &&
        !menuRef.current.contains(event.target)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [open]);

  return (
    <>
      <FloatingReactions />

      {/* Incoming quick chat bubbles */}
      <div className="absolute top-2 left-2 right-16 z-20 flex flex-col items-start gap-1.5 pointer-events-none">
        {bubbles.map((bubble) => (
          <div
            key={bubble.id}
            className="animate-pop-in inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-2xl bg-white border-2 border-ink shadow-hard-2 text-xs font-extrabold max-w-[85%]"
          >
            <PlayerAvatarBadge
              nickname={bubble.nickname}
              avatarColor={bubble.avatarColor}
              avatar={bubble.avatar}
              size="xs"
            />
            <span className="text-slate-600 shrink-0">{bubble.nickname}:</span>
            <span className="truncate">{bubble.text}</span>
          </div>
        ))}
      </div>

      {/* Reactions + quick chat trigger */}
      <div
        ref={menuRef}
        className="reaction-menu absolute top-2 right-2 z-30 flex flex-col items-end gap-2 pointer-events-none"
      >
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          onContextMenu={(e) => e.preventDefault()}
          aria-label="Reacciones y mensajes rápidos"
          aria-expanded={open}
          className="pointer-events-auto arcade-btn min-h-[44px] px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-xl bg-white text-ink font-extrabold text-xs flex items-center gap-1.5 cursor-pointer select-none touch-manipulation"
        >
          <SmilePlus className="w-4 h-4 text-coral" />
          <span className="hidden sm:inline compact:hidden">Reaccionar</span>
        </button>

        <Presence>
        {open && (
          <div className="pointer-events-auto arcade-card rounded-2xl p-3 w-72 max-w-[calc(100vw-2.5rem)] space-y-2.5 animate-pop-in select-none">
            <div className="space-y-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                Reacción
              </div>
              <div className="grid grid-cols-6 gap-1">
                {QUICK_REACTION_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={`Reaccionar con ${emoji}`}
                    onClick={() => {
                      onSendReaction(emoji);
                      setOpen(false);
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                    className="min-h-[44px] py-1.5 rounded-xl border-2 border-ink bg-amber-50 hover:bg-amber-100 text-xl leading-none transition-transform hover:scale-105 cursor-pointer select-none touch-manipulation flex items-center justify-center"
                  >
                    <span className="pointer-events-none select-none" aria-hidden="true">
                      {emoji}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-extrabold uppercase tracking-wider text-slate-600 flex items-center gap-1">
                <MessageCircle className="w-3 h-3" /> Mensaje rápido
              </div>
              <div className="flex flex-wrap gap-1.5">
                {GAME_MESSAGES.map((message) => (
                  <button
                    key={message.id}
                    type="button"
                    onClick={() => {
                      onSendMessage(message.id);
                      setOpen(false);
                    }}
                    className="min-h-[40px] px-2.5 py-1.5 rounded-xl border-2 border-ink bg-sky-50 hover:bg-sky-100 font-extrabold text-xs transition-colors cursor-pointer select-none touch-manipulation"
                  >
                    {message.text}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        </Presence>
      </div>
    </>
  );
};
