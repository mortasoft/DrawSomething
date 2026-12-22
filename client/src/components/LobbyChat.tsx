import React, { useEffect, useRef } from 'react';
import { MessageCircle } from 'lucide-react';
import { ChatMessage, QUICK_MESSAGES } from '@drawsomething/shared';
import { soundFX } from '../utils/sound';
import { PlayerAvatarBadge } from './PlayerAvatarBadge';

interface LobbyChatProps {
  messages: ChatMessage[];
  meId: string;
  onSendMessage: (messageId: string) => void;
}

const LOBBY_MESSAGES = QUICK_MESSAGES.filter((m) =>
  m.contexts.includes('lobby')
);

export const LobbyChat: React.FC<LobbyChatProps> = ({
  messages,
  meId,
  onSendMessage,
}) => {
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = list.scrollHeight;
  }, [messages.length]);

  const visibleMessages = messages.slice(-20);

  return (
    <div className="arcade-card rounded-3xl p-5 sm:p-6 compact:p-3 space-y-3 compact:space-y-2">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-display text-xl font-bold flex items-center gap-2">
          <MessageCircle className="w-5 h-5 text-brand" />
          Chat rápido
        </h2>
        <span className="text-xs font-extrabold uppercase tracking-wider text-slate-600 compact:hidden">
          Mensajes predefinidos
        </span>
      </div>

      <div
        ref={listRef}
        className="max-h-36 overflow-y-auto space-y-1.5 rounded-2xl bg-indigo-50/70 border-2 border-ink p-2.5"
      >
        {visibleMessages.length === 0 ? (
          <p className="text-xs font-bold text-slate-600 text-center py-2 compact:py-0">
            Saluda a tus amigos antes de empezar 👋
          </p>
        ) : (
          visibleMessages.map((message) => {
            const isMe = message.playerId === meId;
            return (
              <div
                key={message.id}
                className={`flex items-start gap-2 animate-pop-in ${
                  isMe ? 'flex-row-reverse text-right' : ''
                }`}
              >
                <PlayerAvatarBadge
                  nickname={message.nickname}
                  avatarColor={message.avatarColor}
                  avatar={message.avatar}
                  size="sm"
                />
                <div
                  className={`max-w-[80%] px-2.5 py-1.5 rounded-2xl border-2 border-ink text-xs font-extrabold ${
                    isMe ? 'bg-amber-100' : 'bg-white'
                  }`}
                >
                  <span className="block text-xs font-bold text-slate-600">
                    {isMe ? 'Tú' : message.nickname}
                  </span>
                  <span>{message.text}</span>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="flex flex-wrap gap-2 compact:gap-1.5">
        {LOBBY_MESSAGES.map((message) => (
          <button
            key={message.id}
            type="button"
            onClick={() => {
              soundFX.playOptionSelect();
              onSendMessage(message.id);
            }}
            className="min-h-[44px] px-3 compact:px-2 py-2 rounded-xl border-2 border-ink bg-slate-50 hover:bg-amber-100 font-extrabold text-xs transition-colors cursor-pointer select-none touch-manipulation"
          >
            {message.text}
          </button>
        ))}
      </div>
    </div>
  );
};
