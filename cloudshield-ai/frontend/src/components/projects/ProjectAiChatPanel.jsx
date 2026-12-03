import React, { useEffect, useState, useRef } from 'react';
import { Sparkles, Send, Bot, User } from 'lucide-react';
import { api } from '../../services/api.js';

const QUICK_PROMPTS = [
  'Why is my AWS bill increasing?',
  'Which resource is consuming the most money?',
  'How can I reduce my cloud expenditure?',
  'Which resources can safely be stopped?',
  'What is my projected monthly bill?',
  'Why was my project placed in protected mode?',
];

export function ProjectAiChatPanel({ projectId, projectName }) {
  const [messages, setMessages] = useState([]);
  const [conversationId, setConversationId] = useState(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [providerInfo, setProviderInfo] = useState(null);
  const endRef = useRef(null);

  useEffect(() => {
    api
      .listProjectConversations(projectId)
      .then((d) => {
        const latest = d.conversations?.[0];
        if (latest) {
          setConversationId(latest.id);
          setMessages(latest.messages || []);
        } else {
          setMessages([]);
          setConversationId(null);
        }
      })
      .catch(() => {});
  }, [projectId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const sendMessage = async (text) => {
    const trimmed = (text ?? input).trim();
    if (!trimmed || sending) return;
    setInput('');
    setSending(true);

    const optimisticUser = { id: `tmp-${Date.now()}`, sender: 'user', message: trimmed };
    setMessages((prev) => [...prev, optimisticUser]);

    try {
      const res = await api.chatProjectAi(projectId, {
        message: trimmed,
        conversationId: conversationId || undefined,
      });
      setConversationId(res.conversationId);
      setProviderInfo({ provider: res.provider, model: res.model });
      setMessages((prev) => [
        ...prev,
        { id: `ai-${Date.now()}`, sender: 'assistant', message: res.reply, metadata: { model: res.model } },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        { id: `err-${Date.now()}`, sender: 'system', message: `Error: ${err.message}` },
      ]);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="glass-panel rounded-3xl p-5 flex flex-col h-[560px] space-y-3 border-violet-400/25">
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800/90">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-violet-500/20 border border-violet-400/40 flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-violet-300" />
          </div>
          <div>
            <h3 className="text-sm font-display font-bold text-white">{projectName} — Scoped AI FinOps Assistant</h3>
            <p className="text-[11px] text-slate-400">
              Isolated context: reads only {projectName} telemetry & history (no cross-project leakage).
            </p>
          </div>
        </div>
        {providerInfo && (
          <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-slate-900 border border-slate-700 text-cyan-300">
            {providerInfo.model}
          </span>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            type="button"
            disabled={sending}
            onClick={() => sendMessage(q)}
            className="text-[11px] px-2.5 py-1 rounded-full bg-slate-900/90 border border-slate-700/80 text-slate-300 hover:border-cyan-400/60 hover:text-cyan-200 transition"
          >
            {q}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto space-y-3 pr-1 py-2">
        {messages.length === 0 && (
          <div className="text-center text-xs text-slate-400 py-12 space-y-2">
            <Bot className="w-8 h-8 text-violet-400 mx-auto opacity-80" />
            <p>Ask anything about {projectName}’s AWS spend, projections, idle resources, or protection status.</p>
          </div>
        )}

        {messages.map((m) => (
          <div key={m.id} className={`flex gap-2.5 ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
            {m.sender !== 'user' && (
              <div className="w-7 h-7 rounded-lg bg-violet-500/20 border border-violet-400/40 flex items-center justify-center shrink-0 mt-0.5">
                <Bot className="w-4 h-4 text-violet-300" />
              </div>
            )}
            <div
              className={`max-w-[82%] rounded-2xl px-4 py-2.5 text-xs leading-relaxed whitespace-pre-wrap ${
                m.sender === 'user'
                  ? 'bg-cyan-500/20 border border-cyan-400/40 text-cyan-50'
                  : m.sender === 'system'
                    ? 'bg-rose-500/15 border border-rose-500/40 text-rose-200'
                    : 'bg-slate-950/80 border border-slate-800 text-slate-200'
              }`}
            >
              {m.message}
            </div>
            {m.sender === 'user' && (
              <div className="w-7 h-7 rounded-lg bg-cyan-500/20 border border-cyan-400/40 flex items-center justify-center shrink-0 mt-0.5">
                <User className="w-4 h-4 text-cyan-300" />
              </div>
            )}
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          sendMessage();
        }}
        className="flex gap-2 pt-2 border-t border-slate-800/90"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Ask ${projectName} AI Assistant...`}
          className="flex-1 px-4 py-2.5 rounded-xl bg-slate-950/80 border border-slate-800 text-xs text-white focus:border-cyan-400 outline-none"
        />
        <button
          type="submit"
          disabled={sending || !input.trim()}
          className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-400 to-violet-500 text-slate-950 font-semibold text-xs flex items-center gap-1.5 disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          <span>{sending ? 'Thinking...' : 'Ask'}</span>
        </button>
      </form>
    </div>
  );
}
