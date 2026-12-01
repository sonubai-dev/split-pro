import React, { useState, useEffect, useRef } from 'react';
import {
  X,
  Bot,
  Check,
  Copy,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Terminal,
  Activity,
  Layers,
  Code,
  FileText,
  AlertCircle,
  ToggleLeft,
  ToggleRight,
  Trash2,
  Sparkles,
  Zap,
  Globe,
  Share2,
  PlayCircle,
  HelpCircle,
  Cpu,
  Key,
  Eye,
  EyeOff,
  RefreshCw,
  Lock,
} from 'lucide-react';
import {
  getAgentState,
  subscribeAgentState,
  setAgentPaused,
  setToolEnabled,
  clearActivityLogs,
  generateAgentPrompt,
  generateToolsJson,
  generateChatGPTToolsJson,
  generateClaudeToolsJson,
  generateExternalAgentScript,
  executeAgentTool,
  subscribeMcpBridgeStatus,
  AGENT_TOOLS,
} from '../agent/tools';
import { AgentAccessState, ToolName } from '../agent/types';
import { getCyberpunkStoryboardSample } from '../lib/sampleArtGenerator';
import { auth, saveUserApiKey, getUserApiKeyRecord, revokeUserApiKey } from '../lib/firebase';

interface AgentDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  onToast: (title: string, desc?: string, type?: 'success' | 'info' | 'warning' | 'error') => void;
}

type TabType = 'overview' | 'external' | 'simulator' | 'logs';

export const AgentDrawer: React.FC<AgentDrawerProps> = ({
  isOpen,
  onClose,
  onToast,
}) => {
  const [state, setState] = useState<AgentAccessState>(getAgentState);
  const [activeTab, setActiveTab] = useState<TabType>('external');
  const [copiedType, setCopiedType] = useState<string | null>(null);
  
  // Simulator state
  const [selectedTool, setSelectedTool] = useState<string>('load_image');
  const [simulatorArgs, setSimulatorArgs] = useState<string>(() => {
    const sample = getCyberpunkStoryboardSample();
    return JSON.stringify({ source: 'url', url: sample.url, name: sample.name }, null, 2);
  });
  const [isExecuting, setIsExecuting] = useState(false);
  const [simulatorOutput, setSimulatorOutput] = useState<string | null>(null);

  const drawerRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const [isMcpLive, setIsMcpLive] = useState(false);

  const rawApiBase = (import.meta.env.VITE_API_BASE_URL || '').trim();
  const apiBase = rawApiBase ? rawApiBase.replace(/\/+$/, '') : '';
  const publicOrigin = (
    apiBase || (typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000')
  ).replace(/\/+$/, '');
  const mcpStreamUrl = `${publicOrigin}/api/mcp`;
  const mcpSseUrl = `${publicOrigin}/api/mcp/sse`;
  const openApiUrl = `${publicOrigin}/api/openapi.json`;

  const [authUid, setAuthUid] = useState<string>(() => auth?.currentUser?.uid || 'anon');
  const storageKeyName = `vistaro_agent_api_key:${authUid}`;
  const storageKeyIdName = `vistaro_agent_api_key_id:${authUid}`;

  // Agent API Key state (scoped cleanly per authenticated uid)
  const [apiKey, setApiKey] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(`vistaro_agent_api_key:${auth?.currentUser?.uid || 'anon'}`);
  });
  const [apiKeyId, setApiKeyId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem(`vistaro_agent_api_key_id:${auth?.currentUser?.uid || 'anon'}`);
  });
  const [showApiKey, setShowApiKey] = useState(false);
  const [isGeneratingKey, setIsGeneratingKey] = useState(false);
  const [isTestingGateway, setIsTestingGateway] = useState(false);
  const [gatewayTestResult, setGatewayTestResult] = useState<{
    ok: boolean;
    message: string;
    latencyMs?: number;
    toolCount?: number;
    credits?: number;
  } | null>(null);

  // Sync account switches & sign-outs so API keys never leak across sessions
  useEffect(() => {
    if (!auth || typeof auth.onAuthStateChanged !== 'function') return;
    const unsub = auth.onAuthStateChanged((user: any) => {
      const nextUid = user?.uid || 'anon';
      setAuthUid(nextUid);
      setGatewayTestResult(null);
      if (typeof window !== 'undefined') {
        localStorage.removeItem('vistaro_agent_api_key');
        localStorage.removeItem('vistaro_agent_api_key_id');
        setApiKey(localStorage.getItem(`vistaro_agent_api_key:${nextUid}`));
        setApiKeyId(localStorage.getItem(`vistaro_agent_api_key_id:${nextUid}`));
      }
      if (user?.uid) {
        getUserApiKeyRecord(user.uid).then((rec) => {
          if (rec?.key) {
            setApiKey(rec.key);
            setApiKeyId(rec.keyId);
            localStorage.setItem(`vistaro_agent_api_key:${user.uid}`, rec.key);
            if (rec.keyId) localStorage.setItem(`vistaro_agent_api_key_id:${user.uid}`, rec.keyId);
          }
        });
      }
    });
    return () => unsub();
  }, []);

  // Load API key record from Firebase when drawer opens
  useEffect(() => {
    if (!isOpen) return;
    const currentUser = auth?.currentUser;
    if (currentUser?.uid) {
      getUserApiKeyRecord(currentUser.uid).then((rec) => {
        if (rec?.key) {
          setApiKey(rec.key);
          setApiKeyId(rec.keyId);
          localStorage.setItem(`vistaro_agent_api_key:${currentUser.uid}`, rec.key);
          if (rec.keyId) localStorage.setItem(`vistaro_agent_api_key_id:${currentUser.uid}`, rec.keyId);
        }
      });
    }
  }, [isOpen]);

  const buildProvisionAuthHeaders = async (): Promise<Record<string, string>> => {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    const currentUser = auth?.currentUser;
    if (currentUser && typeof (currentUser as any).getIdToken === 'function') {
      try {
        const idToken = await (currentUser as any).getIdToken();
        if (idToken) headers.Authorization = `Bearer ${idToken}`;
      } catch {
        // Optional ID token
      }
    }
    return headers;
  };

  const handleGenerateApiKey = async () => {
    try {
      setIsGeneratingKey(true);
      const currentUser = auth?.currentUser;
      const headers = await buildProvisionAuthHeaders();

      // Revoke existing active key before minting replacement to prevent orphaned active keys
      const previousTargetId = apiKeyId || apiKey;
      if (previousTargetId) {
        await fetch(`${apiBase}/api/keys/${encodeURIComponent(previousTargetId)}/revoke`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ userId: currentUser?.uid || 'user_default' }),
        }).catch(() => {});
      }

      const res = await fetch(`${apiBase}/api/keys`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          name: 'Vistaro Studio Agent Key',
          userId: currentUser?.uid || 'user_default',
        }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        if (res.status === 403) {
          throw new Error(
            errBody?.message || 'Sign in with your Vistaro account to mint production API keys.'
          );
        }
        throw new Error(errBody?.message || errBody?.error || `HTTP ${res.status}`);
      }

      const data = await res.json();
      const newKey: string = data.key;
      const newKeyId: string = data.keyId;

      setApiKey(newKey);
      setApiKeyId(newKeyId);
      setGatewayTestResult(null);
      localStorage.setItem(storageKeyName, newKey);
      if (newKeyId) localStorage.setItem(storageKeyIdName, newKeyId);

      if (currentUser?.uid) {
        await saveUserApiKey(currentUser.uid, newKey, 'Vistaro Studio Agent Key', newKeyId);
      }

      await navigator.clipboard.writeText(newKey).catch(() => {});
      onToast(
        'Server-Verified API Key Issued',
        'Key registered on MCP & API Gateway and copied to clipboard.',
        'success'
      );
    } catch (err: any) {
      console.error('Failed to generate API key:', err);
      const isSignInRequired = String(err?.message || '').toLowerCase().includes('sign in');
      onToast(
        isSignInRequired ? 'Authentication Required' : 'Gateway Unavailable',
        err?.message || 'Ensure API server is running (`npm run server:dev`) to mint verified keys.',
        'error'
      );
    } finally {
      setIsGeneratingKey(false);
    }
  };

  const handleRevokeApiKey = async () => {
    try {
      const targetId = apiKeyId || apiKey;
      const currentUser = auth?.currentUser;
      if (targetId) {
        const headers = await buildProvisionAuthHeaders();
        const res = await fetch(`${apiBase}/api/keys/${encodeURIComponent(targetId)}/revoke`, {
          method: 'POST',
          headers,
          body: JSON.stringify({ userId: currentUser?.uid || 'user_default' }),
        });
        if (!res.ok && res.status !== 404) {
          const errJson = await res.json().catch(() => ({}));
          onToast(
            'Revocation Error',
            errJson?.error || errJson?.message || `Failed to revoke key (HTTP ${res.status}).`,
            'error'
          );
          return;
        }
      }

      setApiKey(null);
      setApiKeyId(null);
      setGatewayTestResult(null);
      localStorage.removeItem(storageKeyName);
      localStorage.removeItem(storageKeyIdName);
      if (currentUser?.uid) {
        await revokeUserApiKey(currentUser.uid);
      }
      onToast('API Key Revoked', 'Your agent key is revoked across MCP & REST endpoints.', 'info');
    } catch (err: any) {
      console.error('Failed to revoke API key:', err);
      onToast('Revocation Error', err?.message || 'Unable to reach API server to revoke key.', 'error');
    }
  };

  const handleTestLiveGateway = async () => {
    if (!apiKey) {
      onToast('Generate an API Key First', 'Mint a key above to test live MCP & REST auth.', 'warning');
      return;
    }
    setIsTestingGateway(true);
    const start = performance.now();
    try {
      const [whoamiRes, mcpRes] = await Promise.all([
        fetch(`${apiBase}/api/v1/whoami`, {
          headers: { Authorization: `Bearer ${apiKey}` },
        }),
        fetch(`${apiBase}/api/mcp`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            Authorization: `Bearer ${apiKey}`,
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
        }),
      ]);

      const latencyMs = Math.round(performance.now() - start);
      if (!whoamiRes.ok || !mcpRes.ok) {
        const errJson = await whoamiRes.json().catch(() => ({}));
        setGatewayTestResult({
          ok: false,
          latencyMs,
          message: errJson?.message || `Rejected (whoami=${whoamiRes.status}, mcp=${mcpRes.status}). Try Regenerate if key was revoked.`,
        });
        return;
      }

      const whoami = await whoamiRes.json();
      const mcp = await mcpRes.json();
      const tools = mcp?.result?.tools || [];
      setGatewayTestResult({
        ok: true,
        latencyMs,
        toolCount: tools.length,
        credits: whoami.credits,
        message: `Verified (${whoami.userId}) • ${tools.length} MCP tools live`,
      });
    } catch (err: any) {
      setGatewayTestResult({
        ok: false,
        message: err?.message || 'Unable to reach /api/mcp or /api/v1/whoami.',
      });
    } finally {
      setIsTestingGateway(false);
    }
  };

  // Subscribe to agent state changes
  useEffect(() => {
    const unsubState = subscribeAgentState((newState) => {
      setState(newState);
    });
    const unsubMcp = subscribeMcpBridgeStatus((live) => {
      setIsMcpLive(live);
    });
    return () => {
      unsubState();
      unsubMcp();
    };
  }, []);

  // Check if WebMCP is detected
  const isWebMcpAvailable =
    typeof navigator !== 'undefined' &&
    'modelContext' in navigator &&
    Boolean((navigator as any).modelContext);

  // Keyboard accessibility: ESC to close & focus trap
  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }

      if (e.key === 'Tab' && drawerRef.current) {
        const focusableElements = drawerRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (e.shiftKey) {
          if (document.activeElement === firstElement) {
            e.preventDefault();
            lastElement.focus();
          }
        } else {
          if (document.activeElement === lastElement) {
            e.preventDefault();
            firstElement.focus();
          }
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    setTimeout(() => {
      closeButtonRef.current?.focus();
    }, 50);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const copyToClipboard = async (text: string, label: string, toastTitle: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(label);
      onToast(toastTitle, `${label} copied to clipboard successfully.`, 'success');
      setTimeout(() => setCopiedType(null), 2500);
    } catch {
      onToast('Copy Failed', 'Clipboard access denied by browser.', 'error');
    }
  };

  const handleToolSelectChange = (name: string) => {
    setSelectedTool(name);
    const toolDef = AGENT_TOOLS.find((t) => t.name === name);
    if (!toolDef) return;

    // Provide friendly initial template args based on tool
    if (name === 'load_image') {
      const sample = getCyberpunkStoryboardSample();
      setSimulatorArgs(JSON.stringify({ source: 'url', url: sample.url, name: sample.name }, null, 2));
    } else if (name === 'set_grid') {
      setSimulatorArgs('{\n  "rows": 3,\n  "columns": 3\n}');
    } else if (name === 'set_output') {
      setSimulatorArgs('{\n  "resolution": "8k",\n  "format": "png",\n  "sharpness": "studio8k"\n}');
    } else if (name === 'apply_video_preset') {
      setSimulatorArgs('{\n  "preset": "Instagram Reel"\n}');
    } else if (name === 'set_naming_convention') {
      setSimulatorArgs('{\n  "pattern": "{row}-{col}_{timestamp}"\n}');
    } else {
      const defaultObj: Record<string, any> = {};
      const props = toolDef.inputSchema?.properties || {};
      Object.keys(props).forEach((k) => {
        defaultObj[k] = props[k].default !== undefined ? props[k].default : props[k].type === 'number' ? 0 : '';
      });
      setSimulatorArgs(JSON.stringify(defaultObj, null, 2));
    }
  };

  const handleRunSimulator = async () => {
    setIsExecuting(true);
    setSimulatorOutput(null);
    try {
      let parsedArgs: any = {};
      if (simulatorArgs.trim()) {
        parsedArgs = JSON.parse(simulatorArgs);
      }
      const res = await executeAgentTool(selectedTool, parsedArgs);
      setSimulatorOutput(JSON.stringify(res, null, 2));
      if (res.ok) {
        onToast('Agent Tool Success', res.message || `${selectedTool} executed.`, 'success');
      } else {
        onToast('Agent Tool Warning', res.error || 'Check parameters.', 'warning');
      }
    } catch (err: any) {
      setSimulatorOutput(JSON.stringify({ ok: false, error: err.message }, null, 2));
      onToast('Execution Error', err.message, 'error');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleQuickAction = async (tool: string, args: any, desc: string) => {
    setIsExecuting(true);
    try {
      const res = await executeAgentTool(tool, args);
      if (res.ok) {
        onToast('Action Executed', desc, 'success');
      } else {
        onToast('Action Alert', res.error || res.message || 'Operation failed', 'warning');
      }
    } catch (e: any) {
      onToast('Error', e.message, 'error');
    } finally {
      setIsExecuting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs transition-opacity duration-200"
      aria-modal="true"
      role="dialog"
      aria-label="Agent Access Control Panel"
      onClick={onClose}
    >
      {/* Drawer Container: bottom sheet on mobile, side-drawer on desktop */}
      <div
        ref={drawerRef}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-h-[92vh] sm:max-h-full sm:w-[480px] bg-white dark:bg-[#111827] text-gray-800 dark:text-[#E5E7EB] border-t sm:border-t-0 sm:border-l border-gray-200 dark:border-[#1F2937] shadow-2xl flex flex-col self-end sm:self-auto rounded-t-2xl sm:rounded-none overflow-hidden transition-all duration-300"
      >
        {/* Drawer Header */}
        <div className="px-5 py-3.5 border-b border-gray-200 dark:border-[#1F2937] flex items-center justify-between shrink-0 bg-gray-50/70 dark:bg-[#151D2C]">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center font-mono font-bold">
              <Bot className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-bold tracking-tight text-gray-900 dark:text-white uppercase font-mono">
                  AGENT ACCESS
                </h2>
                <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-semibold">
                  WEBMCP & AI
                </span>
              </div>
              <p className="text-[11px] text-gray-500 dark:text-gray-400">
                ChatGPT · Claude · MCP · Web APIs
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Close Button */}
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close Agent Access Drawer"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-gray-500 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white hover:bg-gray-200 dark:hover:bg-[#1F2937] transition-colors cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center border-b border-gray-200 dark:border-[#1F2937] bg-gray-50/50 dark:bg-[#111827] px-4 shrink-0 text-xs font-medium">
          <button
            type="button"
            onClick={() => setActiveTab('external')}
            className={`py-2.5 px-3 border-b-2 transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'external'
                ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>API Key & Endpoints</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`py-2.5 px-3 border-b-2 transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'overview'
                ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Tools ({AGENT_TOOLS.length})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('logs')}
            className={`py-2.5 px-3 border-b-2 transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'logs'
                ? 'border-blue-600 text-blue-600 dark:border-blue-400 dark:text-blue-400 font-semibold'
                : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>Activity Logs ({state.logs.length})</span>
          </button>
        </div>

        {/* Tab 1: OVERVIEW & CONTROLS */}
        {activeTab === 'overview' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {/* Status Chip */}
            <div className="p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
                <div>
                  <span className="text-xs font-mono font-semibold text-slate-900 dark:text-white block">
                    MCP Tools Ready
                  </span>
                  <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                    Direct execution via API Key & Stdio / SSE Transport
                  </span>
                </div>
              </div>

              <div className="text-right">
                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 font-medium">
                  {AGENT_TOOLS.length} TOOLS AVAILABLE
                </span>
              </div>
            </div>

            {/* Quick 1-Tap Presets */}
            <div className="space-y-2">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                1-TAP AGENT TEST ACTIONS
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const sample = getCyberpunkStoryboardSample();
                    handleQuickAction(
                      'load_image',
                      {
                        source: 'url',
                        url: sample.url,
                        name: sample.name,
                      },
                      'Loaded 4K Anime Storyboard'
                    );
                  }}
                  className="p-2.5 text-left rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-[#131B2B] hover:border-blue-500 transition-colors group"
                >
                  <span className="text-xs font-semibold text-gray-900 dark:text-white block group-hover:text-blue-500">
                    🎬 Load 4K Storyboard
                  </span>
                  <span className="text-[10px] text-gray-500">Built-in 4K Vector Master</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleQuickAction('set_grid', { rows: 3, columns: 3 }, 'Configured 3×3 Instagram Mosaic')
                  }
                  className="p-2.5 text-left rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-[#131B2B] hover:border-blue-500 transition-colors group"
                >
                  <span className="text-xs font-semibold text-gray-900 dark:text-white block group-hover:text-blue-500">
                    📐 3×3 Grid Mosaic
                  </span>
                  <span className="text-[10px] text-gray-500">Instagram 9-panel split</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleQuickAction(
                      'set_output',
                      { resolution: '8k', sharpness: 'studio8k', format: 'png' },
                      'Set 8K Studio Output'
                    )
                  }
                  className="p-2.5 text-left rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-[#131B2B] hover:border-blue-500 transition-colors group"
                >
                  <span className="text-xs font-semibold text-gray-900 dark:text-white block group-hover:text-blue-500">
                    ⚡ 8K Ultra-HD Output
                  </span>
                  <span className="text-[10px] text-gray-500">Studio sharpness & lossless PNG</span>
                </button>

                <button
                  type="button"
                  onClick={() =>
                    handleQuickAction(
                      'apply_video_preset',
                      { preset: 'Instagram Reel' },
                      'Applied Reel Storyboard Preset'
                    )
                  }
                  className="p-2.5 text-left rounded-lg border border-gray-200 dark:border-gray-800 bg-white dark:bg-[#131B2B] hover:border-blue-500 transition-colors group"
                >
                  <span className="text-xs font-semibold text-gray-900 dark:text-white block group-hover:text-blue-500">
                    🎬 Reel Storyboard
                  </span>
                  <span className="text-[10px] text-gray-500">9:16 Ken Burns motion preset</span>
                </button>
              </div>
            </div>

            {/* Compact Automation Boundary */}
            <div className="rounded-xl border border-gray-200 dark:border-[#1F2937] bg-white dark:bg-[#0D131F] overflow-hidden">
              <div className="px-3 py-2 border-b border-gray-200 dark:border-[#1F2937] bg-gray-50 dark:bg-[#151D2C] flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                  SECURITY & CONTROL GUARANTEES
                </span>
                <ShieldCheck className="w-3.5 h-3.5 text-blue-500" />
              </div>

              <div className="grid grid-cols-2 divide-x divide-gray-200 dark:divide-[#1F2937] text-xs p-3 gap-2">
                <div className="space-y-1 pr-1">
                  <span className="text-[10px] font-mono font-bold uppercase text-blue-600 dark:text-blue-400 block">
                    AI AGENT AUTOMATES
                  </span>
                  <ul className="space-y-1 text-[11px] text-gray-600 dark:text-gray-300">
                    <li>• Slicing & grid configuration</li>
                    <li>• Spacing, margins, naming</li>
                    <li>• 8K upscaling & sharpening</li>
                    <li>• Storyboard motion & captions</li>
                  </ul>
                </div>

                <div className="space-y-1 pl-2">
                  <span className="text-[10px] font-mono font-bold uppercase text-gray-500 dark:text-gray-400 block">
                    HUMAN APPROVAL
                  </span>
                  <ul className="space-y-1 text-[11px] text-gray-600 dark:text-gray-300">
                    <li>• Local device file picking</li>
                    <li>• Final ZIP export download</li>
                    <li>• Clearing export history</li>
                    <li>• API Key & Token verification</li>
                  </ul>
                </div>
              </div>
            </div>

            {/* Tool List with Toggles */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-mono font-bold uppercase tracking-wider text-gray-700 dark:text-gray-300">
                  TOOL REGISTRY ({AGENT_TOOLS.length})
                </span>
                <span className="text-[10px] font-mono text-gray-400">
                  Enable/disable per tool
                </span>
              </div>

              <div className="rounded-xl border border-gray-200 dark:border-[#1F2937] divide-y divide-gray-200 dark:divide-[#1F2937] overflow-hidden bg-white dark:bg-[#0D131F] max-h-64 overflow-y-auto">
                {AGENT_TOOLS.map((tool) => {
                  const isEnabled = state.toolToggles[tool.name] !== false;
                  return (
                    <div
                      key={tool.name}
                      className="p-2.5 flex items-center justify-between gap-3 hover:bg-gray-50/50 dark:hover:bg-[#151D2C] transition-colors"
                    >
                      <div className="min-w-0 flex-1">
                        <code className="text-xs font-mono font-semibold text-blue-600 dark:text-blue-400 block truncate">
                          {tool.name}
                        </code>
                        <p className="text-[11px] text-gray-500 dark:text-gray-400 truncate">
                          {tool.description}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => setToolEnabled(tool.name, !isEnabled)}
                        aria-label={`Toggle tool ${tool.name}`}
                        className={`min-h-[36px] min-w-[36px] flex items-center justify-center text-xs font-mono transition-colors ${
                          isEnabled
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-gray-300 dark:text-gray-600'
                        }`}
                      >
                        {isEnabled ? (
                          <ToggleRight className="w-6 h-6" />
                        ) : (
                          <ToggleLeft className="w-6 h-6" />
                        )}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Tab 2: EXTERNAL AGENTS (ChatGPT & Claude) */}
        {activeTab === 'external' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            {/* Live MCP Status Banner */}
            <div
              className={`p-3.5 rounded-xl border flex items-center justify-between transition-all ${
                isMcpLive
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-900 dark:text-emerald-200'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-900 dark:text-amber-200'
              }`}
            >
              <div className="flex items-center gap-3">
                <span className="relative flex h-3 w-3 shrink-0">
                  {isMcpLive && (
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  )}
                  <span
                    className={`relative inline-flex rounded-full h-3 w-3 ${
                      isMcpLive ? 'bg-emerald-500' : 'bg-amber-500'
                    }`}
                  ></span>
                </span>
                <div>
                  <h4 className="text-xs font-bold font-mono">
                    {isMcpLive ? 'MCP & GATEWAY: LIVE + BROWSER CONNECTED' : 'MCP & REST GATEWAY: READY'}
                  </h4>
                  <p className="text-[11px] opacity-80">
                    {isMcpLive
                      ? 'Headless MCP (/api/mcp) + Live Browser Studio bridge (ws://localhost:3001) active.'
                      : 'Headless MCP URL (/api/mcp) & /api/v1/* active. Optionally run "npm run mcp" for live tab relay.'}
                  </p>
                </div>
              </div>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-black/10 dark:bg-white/10">
                /api/mcp
              </span>
            </div>

            {/* Agent API Key & Credentials Card */}
            <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F131C] space-y-3.5 shadow-2xs">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-[#E05D26]/10 text-[#E05D26] flex items-center justify-center font-bold text-xs">
                    <Key className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
                      <span>Agent API Key & Credentials</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.2 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 font-normal">
                        {auth.currentUser ? 'Firebase Cloud Synced' : 'Local Dev Mode'}
                      </span>
                    </h3>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Authenticate external AI agents, Claude Desktop, and ChatGPT Actions
                    </p>
                  </div>
                </div>

                {!apiKey ? (
                  <button
                    type="button"
                    onClick={handleGenerateApiKey}
                    disabled={isGeneratingKey}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#E05D26] hover:bg-[#C94E1B] active:scale-95 transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                  >
                    <Key className="w-3.5 h-3.5" />
                    <span>{isGeneratingKey ? 'Generating...' : 'Generate Key'}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleGenerateApiKey}
                    className="text-[11px] font-medium text-slate-500 hover:text-[#E05D26] transition-colors flex items-center gap-1 cursor-pointer"
                    title="Generate a new key"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Regenerate</span>
                  </button>
                )}
              </div>

              {apiKey ? (
                <div className="space-y-2 pt-1">
                  {/* Key Display Bar */}
                  <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-xs">
                    <span className="truncate text-slate-800 dark:text-slate-200 tracking-wide select-all">
                      {showApiKey
                        ? apiKey
                        : `${apiKey.slice(0, 10)}••••••••••••••••${apiKey.slice(-4)}`}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setShowApiKey(!showApiKey)}
                        className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                        title={showApiKey ? 'Hide API Key' : 'Reveal API Key'}
                      >
                        {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          copyToClipboard(apiKey, 'Agent API Key', 'API Key Copied to Clipboard')
                        }
                        className="p-1.5 rounded text-slate-500 hover:text-[#E05D26] transition-colors cursor-pointer"
                        title="Copy API Key"
                      >
                        {copiedType === 'Agent API Key' ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={handleRevokeApiKey}
                        className="p-1.5 rounded text-slate-400 hover:text-red-500 transition-colors cursor-pointer"
                        title="Revoke and delete this key"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Gateway Test & Integration Snippet */}
                  <div className="p-2.5 rounded-lg bg-slate-100/60 dark:bg-slate-900/60 text-[11px] font-mono text-slate-600 dark:text-slate-400 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="font-semibold text-slate-700 dark:text-slate-300">
                          Auth Header or MCP Query Param:
                        </p>
                        <code className="block select-all text-emerald-600 dark:text-emerald-400">
                          Authorization: Bearer {apiKey.slice(0, 14)}...
                        </code>
                      </div>
                      <button
                        type="button"
                        onClick={handleTestLiveGateway}
                        disabled={isTestingGateway}
                        className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors shrink-0 cursor-pointer disabled:opacity-50"
                      >
                        {isTestingGateway ? 'Testing...' : 'Test MCP Gateway'}
                      </button>
                    </div>
                    {gatewayTestResult && (
                      <div
                        className={`p-2 rounded border text-[10px] ${
                          gatewayTestResult.ok
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                            : 'bg-red-500/10 border-red-500/30 text-red-600 dark:text-red-300'
                        }`}
                      >
                        {gatewayTestResult.ok ? 'PASS: ' : 'FAIL: '}
                        {gatewayTestResult.message}
                        {typeof gatewayTestResult.credits === 'number'
                          ? ` • ${gatewayTestResult.credits} credits`
                          : ''}
                        {typeof gatewayTestResult.latencyMs === 'number'
                          ? ` (${gatewayTestResult.latencyMs}ms)`
                          : ''}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/40 border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 text-center">
                  No active API key. Click <strong>Generate Key</strong> to mint a cryptographic token for MCP URLs, ChatGPT Custom GPTs, Cursor, or LangChain.
                </div>
              )}
            </div>

            {/* Universal MCP Streamable HTTP URL */}
            <div className="p-4 rounded-xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/30 dark:bg-sky-950/20 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-sky-600 text-white flex items-center justify-center font-bold text-xs">
                    URL
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      Universal MCP Streamable HTTP URL
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      Plug any AI agent (Claude, Cursor, Windsurf, Antigravity) cleanly by URL
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      apiKey ? `${mcpStreamUrl}?api_key=${encodeURIComponent(apiKey)}` : mcpStreamUrl,
                      'Universal MCP URL',
                      apiKey ? 'Authenticated MCP URL Copied' : 'MCP URL Copied'
                    )
                  }
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-600 hover:bg-sky-500 text-white transition-colors flex items-center gap-1.5 shrink-0"
                >
                  {copiedType === 'Universal MCP URL' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedType === 'Universal MCP URL' ? 'Copied!' : 'Copy MCP URL'}</span>
                </button>
              </div>
              <div className="p-2 rounded bg-white/80 dark:bg-slate-900/80 border border-sky-200/70 dark:border-sky-900/50 text-[11px] font-mono text-sky-700 dark:text-sky-300 truncate select-all">
                {mcpStreamUrl}
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                Supports <code className="font-mono">POST /api/mcp</code> with Bearer / <code className="font-mono">X-API-Key</code> or <code className="font-mono">?api_key=</code>. Legacy SSE: <code className="font-mono">{mcpSseUrl}</code>.
              </p>
            </div>

            {/* Quick Setup 1: ChatGPT Custom GPT Action */}
            <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/20 dark:bg-emerald-950/20 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-emerald-600 text-white flex items-center justify-center font-bold text-xs">
                    GPT
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      ChatGPT Custom GPT Action (OpenAPI 3.1.0)
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      Operate Vistaro REST Gateway & AI Video from ChatGPT Actions
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      copyToClipboard(
                        openApiUrl,
                        'ChatGPT Schema URL',
                        'OpenAPI 3.1.0 URL Copied'
                      )
                    }
                    className="px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white transition-colors flex items-center gap-1.5"
                  >
                    {copiedType === 'ChatGPT Schema URL' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedType === 'ChatGPT Schema URL' ? 'Copied URL!' : 'Copy Schema URL'}</span>
                  </button>
                </div>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                In ChatGPT Custom GPT Editor &rarr; Actions &rarr; Import from URL &rarr; paste <code className="text-emerald-600 font-mono">{openApiUrl}</code> with Bearer authentication.
              </p>
            </div>

            {/* Quick Setup 2: Claude / Cursor / Antigravity MCP Config */}
            <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/30 dark:bg-blue-950/20 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-blue-600 text-white flex items-center justify-center font-bold text-xs">
                    MCP
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      Claude / Cursor / Antigravity MCP Config
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      Ready-to-paste JSON using live Streamable HTTP MCP URL
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      JSON.stringify(
                        {
                          mcpServers: {
                            vistaro: {
                              url: mcpStreamUrl,
                              headers: {
                                Authorization: `Bearer ${apiKey || '<YOUR_VISTARO_API_KEY>'}`,
                              },
                            },
                          },
                        },
                        null,
                        2
                      ),
                      'MCP Server Config',
                      'MCP Config Copied'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors flex items-center gap-1.5"
                >
                  {copiedType === 'MCP Server Config' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedType === 'MCP Server Config' ? 'Copied!' : 'Copy Config'}</span>
                </button>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                Paste into your AI client MCP config (<code className="text-blue-500 font-mono">mcpServers.vistaro</code>) to enable headless slicing, motion planning & AI video tools.
              </p>
            </div>

            {/* Quick Setup 3: cURL / HTTP Gateway Test */}
            <div className="p-4 rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/20 dark:bg-amber-950/20 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-[#E05D26] text-white flex items-center justify-center font-bold text-xs">
                    API
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      Direct REST API Gateway (cURL)
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      Call /api/v1/* endpoints from any script, LangChain, or n8n
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      `curl -X POST "${publicOrigin}/api/v1/slicer/calculate" -H "Authorization: Bearer ${apiKey || '<YOUR_KEY>'}" -H "Content-Type: application/json" -d '{"width":3240,"height":1350,"splitMode":"vertical","parts":3}'`,
                      'Direct REST API cURL',
                      'cURL Command Copied'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#E05D26] hover:bg-[#C94E1B] text-white transition-colors flex items-center gap-1.5"
                >
                  {copiedType === 'Direct REST API cURL' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedType === 'Direct REST API cURL' ? 'Copied!' : 'Copy cURL'}</span>
                </button>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                Or connect legacy SSE clients to <code className="font-mono text-[#E05D26]">{mcpSseUrl}</code>.
              </p>
            </div>

            {/* Option A: Claude (Anthropic) */}
            <div className="p-4 rounded-xl border border-gray-200 dark:border-[#1F2937] bg-white dark:bg-[#111827] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center font-bold text-xs">
                    C
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      Claude (Anthropic) Tool Schema
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      Formatted for Claude Computer Use & Tools API
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      generateClaudeToolsJson(),
                      'Claude Tools JSON',
                      'Claude Schema Copied'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 hover:bg-gray-200 dark:bg-[#1F2937] dark:hover:bg-[#374151] text-gray-800 dark:text-gray-200 transition-colors flex items-center gap-1.5"
                >
                  {copiedType === 'Claude Tools JSON' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedType === 'Claude Tools JSON' ? 'Copied!' : 'Copy Claude Tools'}</span>
                </button>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                Exports all 24 local canvas tools in Anthropic's <code className="text-blue-500 font-mono">input_schema</code> structure.
              </p>
            </div>

            {/* Option B: ChatGPT (OpenAI) */}
            <div className="p-4 rounded-xl border border-gray-200 dark:border-[#1F2937] bg-white dark:bg-[#111827] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center font-bold text-xs">
                    G
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      ChatGPT (OpenAI) Function Schema
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      OpenAI Function Calling & Custom GPT Actions
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      generateChatGPTToolsJson(),
                      'ChatGPT Functions JSON',
                      'ChatGPT Schema Copied'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 hover:bg-gray-200 dark:bg-[#1F2937] dark:hover:bg-[#374151] text-gray-800 dark:text-gray-200 transition-colors flex items-center gap-1.5"
                >
                  {copiedType === 'ChatGPT Functions JSON' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedType === 'ChatGPT Functions JSON' ? 'Copied!' : 'Copy ChatGPT Schema'}</span>
                </button>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                Formatted as <code className="text-blue-500 font-mono">{`{ type: "function", function: { ... } }`}</code> ready for OpenAI assistants.
              </p>
            </div>

            {/* Option C: Native MCP Server (Claude Desktop & Antigravity) */}
            <div className="p-4 rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/30 dark:bg-blue-950/20 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <div className="w-7 h-7 rounded-md bg-blue-600 text-white flex items-center justify-center font-bold text-xs">
                    MCP
                  </div>
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      Local Stdio MCP Server (CLI Bridge)
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      Local desktop bridge via stdio + WebSocket canvas control
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      JSON.stringify(
                        {
                          mcpServers: {
                            vistaroLocal: {
                              command: 'npx',
                              args: ['-y', 'tsx', 'mcp-server/server.ts'],
                            },
                          },
                        },
                        null,
                        2
                      ),
                      'Local Stdio MCP Config',
                      'Local Stdio Config Copied'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors flex items-center gap-1.5"
                >
                  {copiedType === 'Local Stdio MCP Config' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedType === 'Local Stdio MCP Config' ? 'Copied!' : 'Copy Stdio Config'}</span>
                </button>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                Connects directly to your live Vistaro window via stdio and local WebSocket bridge (<code className="text-blue-500 font-mono">ws://localhost:3001</code>).
              </p>
            </div>

            {/* Option C: Master System Instructions Prompt */}
            <div className="p-4 rounded-xl border border-gray-200 dark:border-[#1F2937] bg-white dark:bg-[#111827] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-blue-500" />
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      Full System Prompt (Chat or Agent)
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      Copy & paste into ChatGPT or Claude chat
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      generateAgentPrompt(),
                      'System Prompt',
                      'System Prompt Copied'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white transition-colors flex items-center gap-1.5"
                >
                  {copiedType === 'System Prompt' ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedType === 'System Prompt' ? 'Copied!' : 'Copy Prompt'}</span>
                </button>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                Instructs any AI model on how VistaroAI works, available canvas tools, parameters, and recommended workflows.
              </p>
            </div>

            {/* Option D: Browser Automation Script */}
            <div className="p-4 rounded-xl border border-gray-200 dark:border-[#1F2937] bg-white dark:bg-[#111827] space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Terminal className="w-5 h-5 text-[#E05D26]" />
                  <div>
                    <h3 className="text-xs font-bold text-gray-900 dark:text-white">
                      Console / Playwright Script
                    </h3>
                    <p className="text-[10px] text-gray-500">
                      Ready-to-run JavaScript snippet
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyToClipboard(
                      generateExternalAgentScript(),
                      'Console Script',
                      'Automation Script Copied'
                    )
                  }
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-gray-100 hover:bg-gray-200 dark:bg-[#1F2937] dark:hover:bg-[#374151] text-gray-800 dark:text-gray-200 transition-colors flex items-center gap-1.5"
                >
                  {copiedType === 'Console Script' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copiedType === 'Console Script' ? 'Copied!' : 'Copy Script'}</span>
                </button>
              </div>
              <p className="text-[11px] text-gray-600 dark:text-gray-300">
                Paste into browser DevTools Console or browser automation agents to control VistaroAI instantly.
              </p>
            </div>
          </div>
        )}

        {/* Tab 3: COPILOT RUNNER (Simulator) */}
        {activeTab === 'simulator' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-4">
            <div className="space-y-1">
              <label className="text-xs font-bold uppercase tracking-wider font-mono text-gray-700 dark:text-gray-300 block">
                Select Tool to Test
              </label>
              <select
                value={selectedTool}
                onChange={(e) => handleToolSelectChange(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-[#131B2B] text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 outline-none"
              >
                {AGENT_TOOLS.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} — {t.description.substring(0, 48)}...
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold uppercase tracking-wider font-mono text-gray-700 dark:text-gray-300">
                  Tool Arguments (JSON)
                </label>
                <span className="text-[10px] text-gray-400 font-mono">
                  {selectedTool}
                </span>
              </div>
              <textarea
                value={simulatorArgs}
                onChange={(e) => setSimulatorArgs(e.target.value)}
                rows={5}
                className="w-full p-2.5 text-xs font-mono rounded-lg border border-gray-300 dark:border-gray-700 bg-gray-50 dark:bg-[#0A0E17] text-gray-900 dark:text-gray-100 focus:ring-2 focus:ring-blue-500 outline-none resize-none"
              />
            </div>

            <button
              type="button"
              disabled={isExecuting}
              onClick={handleRunSimulator}
              className="w-full min-h-[42px] px-4 py-2 rounded-lg text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>{isExecuting ? 'Executing...' : `Execute ${selectedTool}`}</span>
            </button>

            {simulatorOutput && (
              <div className="space-y-1">
                <span className="text-[11px] font-mono font-bold text-gray-700 dark:text-gray-300 block">
                  Execution Result:
                </span>
                <pre className="p-3 rounded-lg bg-gray-50 dark:bg-[#0A0E17] border border-gray-200 dark:border-gray-800 text-[11px] font-mono text-gray-800 dark:text-gray-200 overflow-x-auto max-h-48">
                  {simulatorOutput}
                </pre>
              </div>
            )}
          </div>
        )}

        {/* Tab 4: LIVE ACTIVITY LOGS */}
        {activeTab === 'logs' && (
          <div className="flex-1 overflow-y-auto p-5 space-y-3 font-mono">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-gray-700 dark:text-gray-300">
                LIVE ACTIVITY STREAM ({state.logs.length}/20)
              </span>
              {state.logs.length > 0 && (
                <button
                  type="button"
                  onClick={clearActivityLogs}
                  className="px-2 py-1 text-xs text-gray-400 hover:text-red-500 flex items-center gap-1 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            <div className="space-y-2">
              {state.logs.length === 0 ? (
                <div className="py-12 text-center text-gray-400 text-xs">
                  No tool calls logged yet. Actions from ChatGPT, Claude, or Copilot runner will stream here.
                </div>
              ) : (
                state.logs.map((log) => (
                  <div
                    key={log.id}
                    className="p-2.5 rounded-lg bg-white dark:bg-[#111827] border border-gray-200 dark:border-[#1F2937] flex items-start gap-2.5 text-[11px]"
                  >
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 mt-1.5 ${
                        log.ok ? 'bg-emerald-500' : 'bg-red-500'
                      }`}
                    />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center justify-between gap-1">
                        <span className="font-semibold text-gray-900 dark:text-gray-100">
                          {log.tool}
                        </span>
                        <span className="text-[10px] text-gray-400 shrink-0">
                          {log.time}
                        </span>
                      </div>
                      {log.args && Object.keys(log.args).length > 0 && (
                        <div className="text-[10px] text-gray-500 dark:text-gray-400 truncate">
                          args: {JSON.stringify(log.args)}
                        </div>
                      )}
                      <div
                        className={`text-[10px] truncate ${
                          log.ok
                            ? 'text-gray-600 dark:text-gray-300'
                            : 'text-red-600 dark:text-red-400 font-medium'
                        }`}
                      >
                        {log.message || log.error}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
