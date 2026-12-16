import type { AgentRole, Capability, EngineLocation, ModelInfo, Sensitivity } from '@eco/contracts';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Requête envoyée à un fournisseur, une fois le modèle choisi. */
export interface ProviderRequest {
  model: string;
  messages: ChatMessage[];
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  /**
   * Autorisation à usage unique délivrée par Forge Control (desktop) : le backend la consomme
   * avant tout envoi confidentiel vers une IA distante.
   */
  grant?: string;
  /** Sensibilité déclarée, revérifiée par le backend quand il existe. */
  sensitivity?: Sensitivity;
}

export interface ProviderResponse {
  text: string;
  inputTokens?: number;
  outputTokens?: number;
}

/** Un moteur d'IA (Ollama, llama.cpp, fournisseur distant…) derrière un contrat unique. */
export interface ProviderAdapter {
  id: string;
  label: string;
  location: EngineLocation;
  /** Serveur local lancé ? Réseau ? Fournisseur configuré ? Ne lève jamais d'erreur. */
  available(signal?: AbortSignal): Promise<boolean>;
  listModels(signal?: AbortSignal): Promise<ModelInfo[]>;
  complete(request: ProviderRequest, signal?: AbortSignal): Promise<ProviderResponse>;
}

export type AgentOrAssistant = AgentRole | 'assistant';

/** Un morceau de contenu, avec sa sensibilité si on la connaît (fichier confidentiel, Blueprint…). */
export interface AIPart {
  text: string;
  sensitivity?: Sensitivity;
  /** Origine lisible : « question », « Blueprint du projet »… */
  label?: string;
}

export interface HubRequest {
  agent: AgentOrAssistant;
  system?: string;
  parts: AIPart[];
  needs?: Capability[];
  json?: boolean;
  maxTokens?: number;
  complexity?: 'simple' | 'moyenne' | 'complexe';
  latency?: 'interactive' | 'background';
  /** Projet concerné : sa politique et sa sensibilité s'appliquent. */
  projectId?: string;
}

export interface TaskProfile {
  agent: AgentOrAssistant;
  complexity: 'simple' | 'moyenne' | 'complexe';
  needs: Capability[];
  contextTokens: number;
  sensitivity: Sensitivity;
  latency: 'interactive' | 'background';
}
