import React, { useState, useEffect } from 'react';
import { X, Key, Plus, Trash2, Copy, Check, Terminal } from 'lucide-react';
import {
  UserApiKeyRecord,
  createUserApiKey,
  listUserApiKeys,
  revokeUserApiKey,
} from '../lib/firestoreService';

interface ApiKeysModalProps {
  isOpen: boolean;
  onClose: () => void;
  userId?: string | null;
  onOpenAuth?: () => void;
  onToast?: (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

type ClientTab = 'claude' | 'codex' | 'antigravity' | 'opencode';

export const ApiKeysModal: React.FC<ApiKeysModalProps> = ({
  isOpen,
  onClose,
  userId,
  onOpenAuth,
  onToast,
}) => {
  const [keys, setKeys] = useState<UserApiKeyRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [keyName, setKeyName] = useState('My Agent Key');
  const [newlyCreatedToken, setNewlyCreatedToken] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [activeClient, setActiveClient] = useState<ClientTab>('claude');

  useEffect(() => {
    if (!isOpen || !userId) {
      setKeys([]);
      return;
    }
    setLoading(true);
    listUserApiKeys(userId)
      .then(setKeys)
      .finally(() => setLoading(false));
  }, [isOpen, userId]);

  if (!isOpen) return null;

  const displayToken = newlyCreatedToken || 'vst_live_your_key_here';

  const getClientConfigSnippet = (client: ClientTab): string => {
    switch (client) {
      case 'claude':
        return JSON.stringify(
          {
            mcpServers: {
              vistaro: {
                command: 'npx',
                args: ['tsx', 'e:/vistaro/split-pro/mcp-server/index.ts'],
            env: {
              VISTARO_API_KEY: displayToken,
            },
              },
            },
          },
          null,
          2
        );
      case 'codex':
        return `[mcp_servers.vistaro]
command = "npx"
args = ["tsx", "e:/vistaro/split-pro/mcp-server/index.ts"]

[mcp_servers.vistaro.env]
VISTARO_API_KEY = "${displayToken}"`;
      case 'antigravity':
        return JSON.stringify(
          {
            mcpServers: {
              vistaro: {
                command: 'npx',
                args: ['tsx', 'e:/vistaro/split-pro/mcp-server/index.ts'],
            env: {
              VISTARO_API_KEY: displayToken,
            },
              },
            },
          },
          null,
          2
        );
      case 'opencode':
        return JSON.stringify(
          {
            $schema: 'https://opencode.ai/config.json',
            mcp: {
              vistaro: {
                type: 'local',
                command: ['npx', 'tsx', 'e:/vistaro/split-pro/mcp-server/index.ts'],
                environment: {
                  VISTARO_API_KEY: displayToken,
                },
                enabled: true,
              },
            },
          },
          null,
          2
        );
    }
  };

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
      onToast?.('Copied', 'Copied to clipboard.', 'success');
    } catch {
      onToast?.('Copy Failed', 'Please select and copy manually.', 'warning');
    }
  };

  const handleCreateKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!userId) return;
    setLoading(true);
    try {
      const { rawToken, record } = await createUserApiKey(userId, keyName);
      setKeys((prev) => [record, ...prev]);
      setNewlyCreatedToken(rawToken);
      setKeyName('My Agent Key');
      onToast?.('API Key Created', 'Copy your vst_live_ key now â€” it is only shown once.', 'success');
    } catch (err: any) {
      onToast?.('Key Creation Failed', err?.message || 'Could not save API key.', 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleRevoke = async (keyId: string) => {
    if (!userId) return;
    await revokeUserApiKey(userId, keyId);
    setKeys((prev) => prev.filter((k) => k.id !== keyId));
    onToast?.('API Key Revoked', 'Key removed from Firestore.', 'info');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-2xl bg-white dark:bg-[#0B0E14] border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-[#10B981]/10 text-[#10B981] flex items-center justify-center">
              <Terminal className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                AI Assistant Integrations & API Keys
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Connect Claude, Codex, Antigravity, or OpenCode to automate your workflow
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-5 overflow-y-auto text-xs">
          {/* API Key Management */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Key className="w-3.5 h-3.5 text-[#10B981]" />
                Your API Keys
              </span>
              {!userId && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAuth?.();
                  }}
                  className="text-[11px] font-semibold text-[#10B981] hover:underline cursor-pointer"
                >
                  Sign in to create keys â†’
                </button>
              )}
            </div>

            {userId ? (
              <form onSubmit={handleCreateKey} className="flex gap-2">
                <input
                  type="text"
                  value={keyName}
                  onChange={(e) => setKeyName(e.target.value)}
                  placeholder="Key label (e.g. Claude Code Desktop)"
                  maxLength={80}
                  className="flex-1 px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={loading}
                  className="px-3.5 py-2 rounded-lg bg-[#0B0E14] dark:bg-white text-white dark:text-[#0B0E14] font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Generate Key</span>
                </button>
              </form>
            ) : (
              <p className="text-[11px] text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900/60 p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                Sign in to create and manage API keys for your AI assistants.
              </p>
            )}

            {newlyCreatedToken && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 space-y-1.5">
                <p className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                  New API Key â€” copy and save it now (it won&apos;t be shown again):
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2.5 py-1.5 rounded bg-white dark:bg-slate-950 font-mono text-[11px] text-slate-900 dark:text-emerald-200 break-all border border-emerald-200 dark:border-emerald-900">
                    {newlyCreatedToken}
                  </code>
                  <button
                    type="button"
                    onClick={() => handleCopy(newlyCreatedToken, 'new-token')}
                    className="px-2.5 py-1.5 rounded bg-emerald-600 text-white font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    {copiedId === 'new-token' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>Copy</span>
                  </button>
                </div>
              </div>
            )}

            {keys.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                {keys.map((k) => (
                  <div key={k.id} className="px-3 py-2 flex items-center justify-between bg-white dark:bg-slate-900/40">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">{k.name}</p>
                      <p className="text-[10px] font-mono text-slate-500">{k.prefix}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevoke(k.id)}
                      className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                      title="Revoke key"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Client Config Snippets */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-slate-900 dark:text-white">
                Connect Your AI Assistant
              </span>
              <div className="flex gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                {(
                  [
                    { id: 'claude', label: 'Claude' },
                    { id: 'codex', label: 'Codex' },
                    { id: 'antigravity', label: 'Antigravity' },
                    { id: 'opencode', label: 'OpenCode' },
                  ] as { id: ClientTab; label: string }[]
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveClient(tab.id)}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                      activeClient === tab.id
                        ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-2xs font-semibold'
                        : 'text-slate-500 hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="relative">
              <pre className="p-3 rounded-xl bg-slate-950 text-slate-100 font-mono text-[11px] overflow-x-auto border border-slate-800">
                {getClientConfigSnippet(activeClient)}
              </pre>
              <button
                type="button"
                onClick={() => handleCopy(getClientConfigSnippet(activeClient), 'snippet')}
                className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-md bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-medium flex items-center gap-1 cursor-pointer"
              >
                {copiedId === 'snippet' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>Copy</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
