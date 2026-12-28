/* eslint-disable */
import type { DocumentTypeDecoration } from '@graphql-typed-document-node/core';
export type Maybe<T> = T | null;
export type InputMaybe<T> = Maybe<T>;
export type Exact<T extends { [key: string]: unknown }> = { [K in keyof T]: T[K] };
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]?: Maybe<T[SubKey]> };
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & { [SubKey in K]: Maybe<T[SubKey]> };
export type MakeEmpty<T extends { [key: string]: unknown }, K extends keyof T> = { [_ in K]?: never };
export type Incremental<T> = T | { [P in keyof T]?: P extends ' $fragmentName' | '__typename' ? T[P] : never };
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string; }
  String: { input: string; output: string; }
  Boolean: { input: boolean; output: boolean; }
  Int: { input: number; output: number; }
  Float: { input: number; output: number; }
  Int64: { input: number; output: number; }
  Time: { input: string; output: string; }
};

export type AccountUsage = {
  __typename?: 'AccountUsage';
  aiByPurpose: Array<AiPurposeUsage>;
  aiCost: Array<AiMoney>;
  aiDays: Scalars['Int']['output'];
  aiInputTokens: Scalars['Int64']['output'];
  aiOutputTokens: Scalars['Int64']['output'];
  aiRequests: Scalars['Int']['output'];
  aiTokensToday: Scalars['Int64']['output'];
  fileCount: Scalars['Int']['output'];
  folderCount: Scalars['Int']['output'];
  linkCount: Scalars['Int']['output'];
  quotaBytes: Scalars['Int64']['output'];
  shareCount: Scalars['Int']['output'];
  trashBytes: Scalars['Int64']['output'];
  trashCount: Scalars['Int']['output'];
  usedBytes: Scalars['Int64']['output'];
};

export type Activity = {
  __typename?: 'Activity';
  action: ActivityAction;
  actor: ActivityActor;
  at: Scalars['Time']['output'];
  batchId: Scalars['ID']['output'];
  bytes: Scalars['Int64']['output'];
  files: Scalars['Int64']['output'];
  fromPath?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  name: Scalars['String']['output'];
  newName?: Maybe<Scalars['String']['output']>;
  node?: Maybe<Node>;
  nodeId?: Maybe<Scalars['ID']['output']>;
  nodeKind?: Maybe<NodeKind>;
  note?: Maybe<Scalars['String']['output']>;
  oldName?: Maybe<Scalars['String']['output']>;
  parentPath: Scalars['String']['output'];
  toPath?: Maybe<Scalars['String']['output']>;
  undoOf?: Maybe<Scalars['ID']['output']>;
  undoable: Scalars['Boolean']['output'];
  undoneAt?: Maybe<Scalars['Time']['output']>;
};

export type ActivityAction =
  | 'COPY'
  | 'DELETE'
  | 'EXTRACT'
  | 'MKDIR'
  | 'MOVE'
  | 'OVERWRITE'
  | 'PURGE'
  | 'RENAME'
  | 'RESTORE'
  | 'UPLOAD';

export type ActivityActor = {
  __typename?: 'ActivityActor';
  kind: ActorKind;
  label: Scalars['String']['output'];
  ref: Scalars['String']['output'];
};

export type ActivityActorSummary = {
  __typename?: 'ActivityActorSummary';
  actor: ActivityActor;
  lastAt: Scalars['Time']['output'];
  total: Scalars['Int64']['output'];
};

export type ActivityFilter = {
  actions?: InputMaybe<Array<ActivityAction>>;
  actorKind?: InputMaybe<ActorKind>;
  actorRef?: InputMaybe<Scalars['String']['input']>;
  batchId?: InputMaybe<Scalars['ID']['input']>;
  nodeId?: InputMaybe<Scalars['ID']['input']>;
  since?: InputMaybe<Scalars['Time']['input']>;
  until?: InputMaybe<Scalars['Time']['input']>;
};

export type ActivityPage = {
  __typename?: 'ActivityPage';
  items: Array<Activity>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type ActorKind =
  | 'AGENT'
  | 'ANDROID'
  | 'ASSISTANT'
  | 'CLIP'
  | 'COLLECT'
  | 'FEED'
  | 'IMG'
  | 'JOB'
  | 'RULE'
  | 'SHARE'
  | 'SYSTEM'
  | 'WEB'
  | 'WEBDAV';

export type AdminBackup = {
  __typename?: 'AdminBackup';
  lastOkAt?: Maybe<Scalars['Time']['output']>;
  lastRun?: Maybe<AdminBackupRun>;
  problem?: Maybe<Scalars['String']['output']>;
  problemLevel?: Maybe<Scalars['String']['output']>;
  stale: Scalars['Boolean']['output'];
};

export type AdminBackupOffsite = {
  __typename?: 'AdminBackupOffsite';
  error?: Maybe<Scalars['String']['output']>;
  freeBytes: Scalars['Int64']['output'];
  lastOkAt?: Maybe<Scalars['Time']['output']>;
  newest?: Maybe<Scalars['String']['output']>;
  ok: Scalars['Boolean']['output'];
  oldest?: Maybe<Scalars['String']['output']>;
  snapshots: Scalars['Int']['output'];
  target: Scalars['String']['output'];
  totalBytes: Scalars['Int64']['output'];
  usedBytes: Scalars['Int64']['output'];
};

export type AdminBackupRun = {
  __typename?: 'AdminBackupRun';
  dbBytes: Scalars['Int64']['output'];
  error?: Maybe<Scalars['String']['output']>;
  finishedAt?: Maybe<Scalars['Time']['output']>;
  localBytes: Scalars['Int64']['output'];
  mode: Scalars['String']['output'];
  offsite?: Maybe<AdminBackupOffsite>;
  ok: Scalars['Boolean']['output'];
  startedAt: Scalars['Time']['output'];
};

export type AdminLink = {
  __typename?: 'AdminLink';
  id: Scalars['ID']['output'];
  monthBytes: Scalars['Int64']['output'];
  monthHits: Scalars['Int64']['output'];
  name: Scalars['String']['output'];
  owner: Scalars['String']['output'];
  path: Scalars['String']['output'];
  status: LinkStatus;
};

export type AdminLinkStats = {
  __typename?: 'AdminLinkStats';
  monthBytes: Scalars['Int64']['output'];
  monthHits: Scalars['Int64']['output'];
  monthlyBytesCap: Scalars['Int64']['output'];
  top: Array<AdminLink>;
};

export type AdminOverview = {
  __typename?: 'AdminOverview';
  blobBytes: Scalars['Int64']['output'];
  blobCount: Scalars['Int']['output'];
  contentIndex: ContentIndexStats;
  taskCounts: Array<TaskCount>;
  totalUsedBytes: Scalars['Int64']['output'];
  userCount: Scalars['Int']['output'];
};

export type AdminStorage = {
  __typename?: 'AdminStorage';
  activityBytes: Scalars['Int64']['output'];
  blobs: Scalars['Int64']['output'];
  derivativeBytes: Scalars['Int64']['output'];
  derivatives: Scalars['Int64']['output'];
  logicalBytes: Scalars['Int64']['output'];
  pendingGcBytes: Scalars['Int64']['output'];
  physicalBytes: Scalars['Int64']['output'];
  textIndexBytes: Scalars['Int64']['output'];
};

export type AdminUser = {
  __typename?: 'AdminUser';
  activeSessions: Scalars['Int']['output'];
  aiTokensToday: Scalars['Int64']['output'];
  createdAt: Scalars['Time']['output'];
  disabled: Scalars['Boolean']['output'];
  fileCount: Scalars['Int']['output'];
  id: Scalars['ID']['output'];
  isAdmin: Scalars['Boolean']['output'];
  lastSeenAt?: Maybe<Scalars['Time']['output']>;
  quotaBytes: Scalars['Int64']['output'];
  usedBytes: Scalars['Int64']['output'];
  username: Scalars['String']['output'];
};

export type AdminUserDetail = {
  __typename?: 'AdminUserDetail';
  capabilities: Array<CapabilityState>;
  recentAudit: Array<AuditEntry>;
  revokeAdminBlocked?: Maybe<Scalars['String']['output']>;
  sessions: Array<Session>;
  usage: AccountUsage;
  user: AdminUser;
};

export type AdminUserFilter = {
  order?: InputMaybe<AdminUserOrder>;
  q?: InputMaybe<Scalars['String']['input']>;
  role?: InputMaybe<AdminUserRole>;
  status?: InputMaybe<AdminUserStatus>;
};

export type AdminUserOrder =
  | 'AI_TOKENS'
  | 'CREATED'
  | 'LAST_SEEN'
  | 'USED'
  | 'USERNAME';

export type AdminUserPage = {
  __typename?: 'AdminUserPage';
  items: Array<AdminUser>;
  nextCursor?: Maybe<Scalars['String']['output']>;
  total: Scalars['Int']['output'];
};

export type AdminUserRole =
  | 'ADMIN'
  | 'USER';

export type AdminUserStatus =
  | 'ACTIVE'
  | 'DISABLED';

export type AiBalance = {
  __typename?: 'AiBalance';
  alert?: Maybe<Scalars['Float']['output']>;
  amount?: Maybe<Scalars['Float']['output']>;
  at: Scalars['Time']['output'];
  currency: Scalars['String']['output'];
  low: Scalars['Boolean']['output'];
  unlimited: Scalars['Boolean']['output'];
  used?: Maybe<Scalars['Float']['output']>;
};

export type AiCheckResult = {
  __typename?: 'AiCheckResult';
  keyUnverified: Scalars['Boolean']['output'];
  latencyMs: Scalars['Int']['output'];
  message: Scalars['String']['output'];
  models: Array<AiModel>;
  ok: Scalars['Boolean']['output'];
  reply: Scalars['String']['output'];
  status: Scalars['Int']['output'];
};

export type AiConversation = {
  __typename?: 'AiConversation';
  cachedTokens: Scalars['Int64']['output'];
  cost: Array<AiMoney>;
  createdAt: Scalars['Time']['output'];
  direct: Scalars['Boolean']['output'];
  entries: Scalars['Int']['output'];
  id: Scalars['ID']['output'];
  inputTokens: Scalars['Int64']['output'];
  model: Scalars['String']['output'];
  outputTokens: Scalars['Int64']['output'];
  providerId?: Maybe<Scalars['ID']['output']>;
  runStatus?: Maybe<AiRunStatus>;
  runner: AiRunner;
  scheduleId?: Maybe<Scalars['ID']['output']>;
  title: Scalars['String']['output'];
  updatedAt: Scalars['Time']['output'];
};

export type AiHealth = {
  __typename?: 'AiHealth';
  lastError: Scalars['String']['output'];
  lastErrorAt?: Maybe<Scalars['Time']['output']>;
  lastOkAt?: Maybe<Scalars['Time']['output']>;
  latencyMs?: Maybe<Scalars['Int']['output']>;
};

export type AiModel = {
  __typename?: 'AiModel';
  contextWindow?: Maybe<Scalars['Int']['output']>;
  enabled: Scalars['Boolean']['output'];
  id: Scalars['String']['output'];
  isNew: Scalars['Boolean']['output'];
  maxOutput?: Maybe<Scalars['Int']['output']>;
  metaSource: Scalars['String']['output'];
  missing: Scalars['Boolean']['output'];
  name: Scalars['String']['output'];
  overridden: Array<Scalars['String']['output']>;
  price?: Maybe<AiPrice>;
  reasoning?: Maybe<Array<Scalars['String']['output']>>;
  source: AiModelSource;
  thinking?: Maybe<Scalars['String']['output']>;
  tools?: Maybe<Scalars['Boolean']['output']>;
  vision?: Maybe<Scalars['Boolean']['output']>;
};

export type AiModelChange = {
  delete?: InputMaybe<Scalars['Boolean']['input']>;
  enabled?: InputMaybe<Scalars['Boolean']['input']>;
  id: Scalars['String']['input'];
  name?: InputMaybe<Scalars['String']['input']>;
  override?: InputMaybe<AiModelOverrideInput>;
};

export type AiModelOverrideInput = {
  contextWindow?: InputMaybe<Scalars['Int']['input']>;
  maxOutput?: InputMaybe<Scalars['Int']['input']>;
  priceCacheRead?: InputMaybe<Scalars['Float']['input']>;
  priceCurrency?: InputMaybe<Scalars['String']['input']>;
  priceInput?: InputMaybe<Scalars['Float']['input']>;
  priceOutput?: InputMaybe<Scalars['Float']['input']>;
  reasoning?: InputMaybe<Array<Scalars['String']['input']>>;
  thinking?: InputMaybe<Scalars['String']['input']>;
  tools?: InputMaybe<Scalars['Boolean']['input']>;
  vision?: InputMaybe<Scalars['Boolean']['input']>;
};

export type AiModelRef = {
  __typename?: 'AiModelRef';
  model: Scalars['String']['output'];
  providerId: Scalars['ID']['output'];
};

export type AiModelSource =
  | 'MANUAL'
  | 'UPSTREAM';

export type AiMoney = {
  __typename?: 'AiMoney';
  amount: Scalars['Float']['output'];
  currency: Scalars['String']['output'];
};

export type AiPrice = {
  __typename?: 'AiPrice';
  cacheRead?: Maybe<Scalars['Float']['output']>;
  currency: Scalars['String']['output'];
  input?: Maybe<Scalars['Float']['output']>;
  output?: Maybe<Scalars['Float']['output']>;
};

export type AiPrompt = {
  __typename?: 'AiPrompt';
  content: Scalars['String']['output'];
  toolGuide: Scalars['String']['output'];
  toolGuideEnabled: Scalars['Boolean']['output'];
};

export type AiProvider = {
  __typename?: 'AiProvider';
  balance?: Maybe<AiBalance>;
  baseUrl: Scalars['String']['output'];
  dailyTokens: Scalars['Int64']['output'];
  hasKey: Scalars['Boolean']['output'];
  health?: Maybe<AiHealth>;
  id: Scalars['ID']['output'];
  kind: AiProviderKind;
  modelCount: Scalars['Int']['output'];
  modelList: Array<AiModel>;
  models: Array<Scalars['String']['output']>;
  name: Scalars['String']['output'];
  newModels: Scalars['Int']['output'];
  site: Scalars['Boolean']['output'];
  sort: Scalars['Int']['output'];
  state: AiProviderState;
  stateAt?: Maybe<Scalars['Time']['output']>;
  stateReason: Scalars['String']['output'];
  syncedAt?: Maybe<Scalars['Time']['output']>;
  updatedAt: Scalars['Time']['output'];
  usedTokens: Scalars['Int64']['output'];
};


export type AiProviderModelListArgs = {
  all?: InputMaybe<Scalars['Boolean']['input']>;
};

export type AiProviderInput = {
  balanceAlert?: InputMaybe<Scalars['Float']['input']>;
  baseUrl: Scalars['String']['input'];
  dailyTokens?: InputMaybe<Scalars['Int64']['input']>;
  key?: InputMaybe<Scalars['String']['input']>;
  kind: AiProviderKind;
  models?: InputMaybe<Array<Scalars['String']['input']>>;
  name: Scalars['String']['input'];
};

export type AiProviderKind =
  | 'ANTHROPIC'
  | 'GOOGLE'
  | 'OPENAI'
  | 'OPENAI_RESPONSES';

export type AiProviderState =
  | 'AUTO_OFF'
  | 'OFF'
  | 'ON';

export type AiPurposeUsage = {
  __typename?: 'AiPurposeUsage';
  cost: Array<AiMoney>;
  inputTokens: Scalars['Int64']['output'];
  outputTokens: Scalars['Int64']['output'];
  purpose: Scalars['String']['output'];
  requests: Scalars['Int']['output'];
};

export type AiRun = {
  __typename?: 'AiRun';
  approval?: Maybe<Scalars['String']['output']>;
  conversationId: Scalars['ID']['output'];
  createdAt: Scalars['Time']['output'];
  error: Scalars['String']['output'];
  finishedAt?: Maybe<Scalars['Time']['output']>;
  id: Scalars['ID']['output'];
  startedAt?: Maybe<Scalars['Time']['output']>;
  status: AiRunStatus;
};

export type AiRunStatus =
  | 'DONE'
  | 'FAILED'
  | 'QUEUED'
  | 'RUNNING'
  | 'STOPPED'
  | 'WAITING';

export type AiRunner =
  | 'DEVICE'
  | 'SERVER';

export type AiSchedule = {
  __typename?: 'AiSchedule';
  createdAt: Scalars['Time']['output'];
  enabled: Scalars['Boolean']['output'];
  id: Scalars['ID']['output'];
  lastConversationId?: Maybe<Scalars['ID']['output']>;
  lastCost: Array<AiMoney>;
  lastError: Scalars['String']['output'];
  lastRunAt?: Maybe<Scalars['Time']['output']>;
  lastStatus?: Maybe<Scalars['String']['output']>;
  model: Scalars['String']['output'];
  nextRunAt?: Maybe<Scalars['Time']['output']>;
  prompt: Scalars['String']['output'];
  providerId?: Maybe<Scalars['ID']['output']>;
  rule: AiScheduleRule;
  title: Scalars['String']['output'];
  tz: Scalars['String']['output'];
  updatedAt: Scalars['Time']['output'];
};

export type AiScheduleInput = {
  enabled?: InputMaybe<Scalars['Boolean']['input']>;
  model: Scalars['String']['input'];
  prompt: Scalars['String']['input'];
  providerId: Scalars['ID']['input'];
  rule: AiScheduleRuleInput;
  title: Scalars['String']['input'];
  tz: Scalars['String']['input'];
};

export type AiScheduleKind =
  | 'DAILY'
  | 'MONTHLY'
  | 'WEEKLY';

export type AiScheduleRule = {
  __typename?: 'AiScheduleRule';
  day?: Maybe<Scalars['Int']['output']>;
  kind: AiScheduleKind;
  time: Scalars['String']['output'];
  weekdays: Array<Scalars['Int']['output']>;
};

export type AiScheduleRuleInput = {
  day?: InputMaybe<Scalars['Int']['input']>;
  kind: AiScheduleKind;
  time: Scalars['String']['input'];
  weekdays?: InputMaybe<Array<Scalars['Int']['input']>>;
};

export type AiUsageRow = {
  __typename?: 'AiUsageRow';
  cachedTokens: Scalars['Int64']['output'];
  cost?: Maybe<Scalars['Float']['output']>;
  currency?: Maybe<Scalars['String']['output']>;
  day: Scalars['String']['output'];
  estimated: Scalars['Boolean']['output'];
  inputTokens: Scalars['Int64']['output'];
  model: Scalars['String']['output'];
  outputTokens: Scalars['Int64']['output'];
  purpose: Scalars['String']['output'];
  requests: Scalars['Int']['output'];
  userId: Scalars['ID']['output'];
  userName: Scalars['String']['output'];
};

export type AiVisionCandidate = {
  __typename?: 'AiVisionCandidate';
  model: Scalars['String']['output'];
  name: Scalars['String']['output'];
  price?: Maybe<AiPrice>;
  providerId: Scalars['ID']['output'];
  providerName: Scalars['String']['output'];
};

export type AiVisionMine = {
  __typename?: 'AiVisionMine';
  enabled: Scalars['Boolean']['output'];
  siteEnabled: Scalars['Boolean']['output'];
  stats: AiVisionStats;
};

export type AiVisionSettings = {
  __typename?: 'AiVisionSettings';
  candidates: Array<AiVisionCandidate>;
  dailyLimit: Scalars['Int']['output'];
  enabled: Scalars['Boolean']['output'];
  estimate?: Maybe<AiMoney>;
  model?: Maybe<Scalars['String']['output']>;
  paused: Scalars['String']['output'];
  providerId?: Maybe<Scalars['ID']['output']>;
  stats: AiVisionStats;
};

export type AiVisionSettingsInput = {
  dailyLimit: Scalars['Int']['input'];
  enabled: Scalars['Boolean']['input'];
  model?: InputMaybe<Scalars['String']['input']>;
  providerId?: InputMaybe<Scalars['ID']['input']>;
};

export type AiVisionStats = {
  __typename?: 'AiVisionStats';
  failed: Scalars['Int']['output'];
  queued: Scalars['Int']['output'];
  recognized: Scalars['Int']['output'];
  today: Scalars['Int']['output'];
};

export type AppPassword = {
  __typename?: 'AppPassword';
  createdAt: Scalars['Time']['output'];
  id: Scalars['ID']['output'];
  lastUsedAt?: Maybe<Scalars['Time']['output']>;
  name: Scalars['String']['output'];
};

export type ArchiveEntry = {
  __typename?: 'ArchiveEntry';
  downloadable: Scalars['Boolean']['output'];
  flag?: Maybe<Scalars['String']['output']>;
  idx: Scalars['Int']['output'];
  isDir: Scalars['Boolean']['output'];
  modifiedAt?: Maybe<Scalars['Time']['output']>;
  name: Scalars['String']['output'];
  path: Scalars['String']['output'];
  previewable: Scalars['Boolean']['output'];
  size: Scalars['Int64']['output'];
};

export type ArchiveEntryPage = {
  __typename?: 'ArchiveEntryPage';
  items: Array<ArchiveEntry>;
  nextCursor?: Maybe<Scalars['String']['output']>;
  total: Scalars['Int']['output'];
};

export type ArchiveInfo = {
  __typename?: 'ArchiveInfo';
  encrypted: Scalars['Boolean']['output'];
  entryCount: Scalars['Int']['output'];
  error?: Maybe<Scalars['String']['output']>;
  fileCount: Scalars['Int']['output'];
  format: Scalars['String']['output'];
  solid: Scalars['Boolean']['output'];
  status: ArchiveStatus;
  totalSize: Scalars['Int64']['output'];
};

export type ArchiveStatus =
  | 'DONE'
  | 'FAILED'
  | 'PENDING'
  | 'TRUNCATED'
  | 'UNSUPPORTED';

export type AssistantAccess = {
  __typename?: 'AssistantAccess';
  disabled: Scalars['Boolean']['output'];
  groups: Array<AssistantGroup>;
};

export type AssistantGroup = {
  __typename?: 'AssistantGroup';
  defaultPermission: AssistantPermission;
  key: Scalars['String']['output'];
  label: Scalars['String']['output'];
  outbound: Scalars['Boolean']['output'];
  permission: AssistantPermission;
  scopes: Array<Scalars['String']['output']>;
};

export type AssistantGroupInput = {
  key: Scalars['String']['input'];
  permission: AssistantPermission;
};

export type AssistantPermission =
  | 'ALLOW'
  | 'ASK'
  | 'DENY';

export type AuditAction =
  | 'ADMIN_GRANT'
  | 'ADMIN_REVOKE'
  | 'AI_PROVIDER'
  | 'AI_SITE_SETTINGS'
  | 'CAPABILITY_SET'
  | 'LINK_ADMIN'
  | 'SELF_CAPABILITY'
  | 'SELF_PASSWORD_CHANGE'
  | 'SELF_SESSION_REVOKE'
  | 'SESSION_REVOKE'
  | 'SESSION_REVOKE_ALL'
  | 'SITE_SETTINGS'
  | 'TASKS_RETRY'
  | 'USER_CREATE'
  | 'USER_DISABLE'
  | 'USER_ENABLE'
  | 'USER_PASSWORD_RESET'
  | 'USER_QUOTA';

export type AuditEntry = {
  __typename?: 'AuditEntry';
  action: AuditAction;
  actorId?: Maybe<Scalars['ID']['output']>;
  actorName: Scalars['String']['output'];
  at: Scalars['Time']['output'];
  changes: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  ip: Scalars['String']['output'];
  summary: Scalars['String']['output'];
  targetId?: Maybe<Scalars['ID']['output']>;
  targetKind: Scalars['String']['output'];
  targetName: Scalars['String']['output'];
  via: Scalars['String']['output'];
};

export type AuditFilter = {
  actions?: InputMaybe<Array<AuditAction>>;
  actorId?: InputMaybe<Scalars['ID']['input']>;
  after?: InputMaybe<Scalars['Time']['input']>;
  before?: InputMaybe<Scalars['Time']['input']>;
  q?: InputMaybe<Scalars['String']['input']>;
  targetId?: InputMaybe<Scalars['ID']['input']>;
};

export type AuditPage = {
  __typename?: 'AuditPage';
  items: Array<AuditEntry>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type AuthPayload = {
  __typename?: 'AuthPayload';
  accessToken: Scalars['String']['output'];
  user: User;
};

export type AutoRule = {
  __typename?: 'AutoRule';
  archiveByType: Scalars['Boolean']['output'];
  archiveFolderId?: Maybe<Scalars['ID']['output']>;
  archiveFolderPath?: Maybe<Scalars['String']['output']>;
  assistant?: Maybe<AutoRuleAssistant>;
  createdAt: Scalars['Time']['output'];
  describe?: Maybe<AutoRuleDescribe>;
  enabled: Scalars['Boolean']['output'];
  enabledAt?: Maybe<Scalars['Time']['output']>;
  extensions: Array<Scalars['String']['output']>;
  folderId?: Maybe<Scalars['ID']['output']>;
  folderPath?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  lastRunAt?: Maybe<Scalars['Time']['output']>;
  name: Scalars['String']['output'];
  namePattern: Scalars['String']['output'];
  renameBlocked?: Maybe<Scalars['String']['output']>;
  renameTemplate: Scalars['String']['output'];
  updatedAt: Scalars['Time']['output'];
};

export type AutoRuleAssistant = {
  __typename?: 'AutoRuleAssistant';
  model: Scalars['String']['output'];
  prompt: Scalars['String']['output'];
  providerId?: Maybe<Scalars['ID']['output']>;
};

export type AutoRuleAssistantInput = {
  model: Scalars['String']['input'];
  prompt: Scalars['String']['input'];
  providerId: Scalars['ID']['input'];
};

export type AutoRuleDescribe = {
  __typename?: 'AutoRuleDescribe';
  model: Scalars['String']['output'];
  providerId?: Maybe<Scalars['ID']['output']>;
};

export type AutoRuleDescribeInput = {
  model: Scalars['String']['input'];
  providerId: Scalars['ID']['input'];
};

export type AutoRuleInput = {
  archiveByType?: InputMaybe<Scalars['Boolean']['input']>;
  archiveFolderId?: InputMaybe<Scalars['ID']['input']>;
  assistant?: InputMaybe<AutoRuleAssistantInput>;
  describe?: InputMaybe<AutoRuleDescribeInput>;
  extensions?: InputMaybe<Array<Scalars['String']['input']>>;
  folderId: Scalars['ID']['input'];
  name: Scalars['String']['input'];
  namePattern?: InputMaybe<Scalars['String']['input']>;
  renameTemplate?: InputMaybe<Scalars['String']['input']>;
};

export type AutoRulePreview = {
  __typename?: 'AutoRulePreview';
  assistant: Scalars['Boolean']['output'];
  assistantNote?: Maybe<Scalars['String']['output']>;
  describe: Scalars['Boolean']['output'];
  describeNote?: Maybe<Scalars['String']['output']>;
  fromPath: Scalars['String']['output'];
  inFolder: Scalars['Boolean']['output'];
  matched: Scalars['Boolean']['output'];
  newFolder?: Maybe<Scalars['String']['output']>;
  reason?: Maybe<Scalars['String']['output']>;
  renameNote?: Maybe<Scalars['String']['output']>;
  toPath: Scalars['String']['output'];
};

export type AutoRuleRun = {
  __typename?: 'AutoRuleRun';
  aiConversationId?: Maybe<Scalars['ID']['output']>;
  aiError?: Maybe<Scalars['String']['output']>;
  aiStatus?: Maybe<Scalars['String']['output']>;
  attempts: Scalars['Int']['output'];
  batchId?: Maybe<Scalars['ID']['output']>;
  createdAt: Scalars['Time']['output'];
  describeNote?: Maybe<Scalars['String']['output']>;
  describeStatus?: Maybe<Scalars['String']['output']>;
  error?: Maybe<Scalars['String']['output']>;
  finalName: Scalars['String']['output'];
  finishedAt?: Maybe<Scalars['Time']['output']>;
  fromPath: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  nodeId: Scalars['ID']['output'];
  originalName: Scalars['String']['output'];
  renameNote?: Maybe<Scalars['String']['output']>;
  ruleId: Scalars['ID']['output'];
  ruleName: Scalars['String']['output'];
  status: AutoRuleRunStatus;
  toPath: Scalars['String']['output'];
  undoable: Scalars['Boolean']['output'];
};

export type AutoRuleRunPage = {
  __typename?: 'AutoRuleRunPage';
  items: Array<AutoRuleRun>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type AutoRuleRunStatus =
  | 'DONE'
  | 'FAILED'
  | 'PENDING'
  | 'SKIPPED'
  | 'UNDONE';

export type Capability =
  | 'AI_DESCRIBE'
  | 'AUTO_RENAME';

export type CapabilityState = {
  __typename?: 'CapabilityState';
  accountAllowed: Scalars['Boolean']['output'];
  effective: Scalars['Boolean']['output'];
  key: Capability;
  label: Scalars['String']['output'];
  reason: Scalars['String']['output'];
  selfEnabled?: Maybe<Scalars['Boolean']['output']>;
  siteEnabled: Scalars['Boolean']['output'];
};

export type ChatMessage = {
  __typename?: 'ChatMessage';
  body: Scalars['String']['output'];
  createdAt: Scalars['Time']['output'];
  id: Scalars['ID']['output'];
  node?: Maybe<Node>;
  source: Scalars['String']['output'];
};

export type Clip = {
  __typename?: 'Clip';
  assets?: Maybe<Node>;
  byline: Scalars['String']['output'];
  createdAt: Scalars['Time']['output'];
  excerpt: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  images: Scalars['Int']['output'];
  node?: Maybe<Node>;
  publishedAt?: Maybe<Scalars['Time']['output']>;
  readAt?: Maybe<Scalars['Time']['output']>;
  site: Scalars['String']['output'];
  title: Scalars['String']['output'];
  url: Scalars['String']['output'];
  words: Scalars['Int']['output'];
};

export type ClipPage = {
  __typename?: 'ClipPage';
  items: Array<Clip>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type ClipPrefs = {
  __typename?: 'ClipPrefs';
  byMonth: Scalars['Boolean']['output'];
  folder: Scalars['String']['output'];
};

export type ClipPrefsInput = {
  byMonth: Scalars['Boolean']['input'];
  folder: Scalars['String']['input'];
};

export type ClipResult = {
  __typename?: 'ClipResult';
  existing?: Maybe<Clip>;
  job?: Maybe<Job>;
};

export type ClipSite = {
  __typename?: 'ClipSite';
  site: Scalars['String']['output'];
  total: Scalars['Int64']['output'];
};

export type CollectAuth = {
  __typename?: 'CollectAuth';
  accessToken: Scalars['String']['output'];
};

export type CollectUpload = {
  __typename?: 'CollectUpload';
  createdAt: Scalars['Time']['output'];
  name: Scalars['String']['output'];
  size: Scalars['Int64']['output'];
};

export type ContentHit = {
  __typename?: 'ContentHit';
  highlights: Array<TextRange>;
  node: Node;
  page?: Maybe<Scalars['Int']['output']>;
  snippet: Scalars['String']['output'];
};

export type ContentHitPage = {
  __typename?: 'ContentHitPage';
  items: Array<ContentHit>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type ContentIndexStats = {
  __typename?: 'ContentIndexStats';
  done: Scalars['Int']['output'];
  empty: Scalars['Int']['output'];
  enabled: Scalars['Boolean']['output'];
  failed: Scalars['Int']['output'];
  pending: Scalars['Int']['output'];
  textBytes: Scalars['Int64']['output'];
  truncated: Scalars['Int']['output'];
  unsupported: Scalars['Int']['output'];
};

export type DirectLink = {
  __typename?: 'DirectLink';
  allowNoReferer?: Maybe<Scalars['Boolean']['output']>;
  autoPause: Scalars['Boolean']['output'];
  bytesTotal: Scalars['Int64']['output'];
  createdAt: Scalars['Time']['output'];
  dailyBytesCap?: Maybe<Scalars['Int64']['output']>;
  expiresAt?: Maybe<Scalars['Time']['output']>;
  hasGps: Scalars['Boolean']['output'];
  hitsTotal: Scalars['Int64']['output'];
  id: Scalars['ID']['output'];
  last30Days: LinkUsage;
  lastHitAt?: Maybe<Scalars['Time']['output']>;
  mime?: Maybe<Scalars['String']['output']>;
  name: Scalars['String']['output'];
  nodeId: Scalars['ID']['output'];
  path: Scalars['String']['output'];
  pauseReason?: Maybe<Scalars['String']['output']>;
  refererHosts?: Maybe<Array<Scalars['String']['output']>>;
  size?: Maybe<Scalars['Int64']['output']>;
  source: Scalars['String']['output'];
  status: LinkStatus;
  today: LinkUsage;
  token: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type DirectLinkInput = {
  allowNoReferer?: InputMaybe<Scalars['Boolean']['input']>;
  autoPause: Scalars['Boolean']['input'];
  dailyBytesCap?: InputMaybe<Scalars['Int64']['input']>;
  expiresAt?: InputMaybe<Scalars['Time']['input']>;
  refererHosts?: InputMaybe<Array<Scalars['String']['input']>>;
};

export type DirectLinkPage = {
  __typename?: 'DirectLinkPage';
  items: Array<DirectLink>;
  nextCursor?: Maybe<Scalars['String']['output']>;
  total: Scalars['Int']['output'];
};

export type DuplicateGroup = {
  __typename?: 'DuplicateGroup';
  copies: Scalars['Int']['output'];
  files: Array<SpaceFile>;
  sha256: Scalars['String']['output'];
  size: Scalars['Int64']['output'];
};

export type DuplicatePage = {
  __typename?: 'DuplicatePage';
  items: Array<DuplicateGroup>;
  nextOffset?: Maybe<Scalars['Int']['output']>;
};

export type EmbeddedSubtitle = {
  __typename?: 'EmbeddedSubtitle';
  default: Scalars['Boolean']['output'];
  label: Scalars['String']['output'];
  lang: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type Feed = {
  __typename?: 'Feed';
  assetPattern: Scalars['String']['output'];
  createdAt: Scalars['Time']['output'];
  enabled: Scalars['Boolean']['output'];
  excludeWords: Scalars['String']['output'];
  failCount: Scalars['Int']['output'];
  folder?: Maybe<Node>;
  folderPath?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  includeWords: Scalars['String']['output'];
  intervalMinutes: Scalars['Int']['output'];
  itemCount: Scalars['Int']['output'];
  keepLast: Scalars['Int']['output'];
  kind: FeedKind;
  lastCheckedAt?: Maybe<Scalars['Time']['output']>;
  lastError?: Maybe<Scalars['String']['output']>;
  lastOkAt?: Maybe<Scalars['Time']['output']>;
  latestAt?: Maybe<Scalars['Time']['output']>;
  mode: FeedMode;
  newCount: Scalars['Int']['output'];
  nextCheckAt: Scalars['Time']['output'];
  prerelease: Scalars['Boolean']['output'];
  siteUrl: Scalars['String']['output'];
  title: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type FeedInput = {
  assetPattern?: InputMaybe<Scalars['String']['input']>;
  enabled?: InputMaybe<Scalars['Boolean']['input']>;
  excludeWords?: InputMaybe<Scalars['String']['input']>;
  folderId?: InputMaybe<Scalars['ID']['input']>;
  includeWords?: InputMaybe<Scalars['String']['input']>;
  initial?: InputMaybe<Scalars['Int']['input']>;
  intervalMinutes?: InputMaybe<Scalars['Int']['input']>;
  keepLast?: InputMaybe<Scalars['Int']['input']>;
  mode?: InputMaybe<FeedMode>;
  prerelease?: InputMaybe<Scalars['Boolean']['input']>;
  title?: InputMaybe<Scalars['String']['input']>;
  url?: InputMaybe<Scalars['String']['input']>;
};

export type FeedItem = {
  __typename?: 'FeedItem';
  createdAt: Scalars['Time']['output'];
  enclosureSize?: Maybe<Scalars['Int64']['output']>;
  enclosureType: Scalars['String']['output'];
  enclosureUrl: Scalars['String']['output'];
  error?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  jobId?: Maybe<Scalars['ID']['output']>;
  node?: Maybe<Node>;
  publishedAt?: Maybe<Scalars['Time']['output']>;
  state: FeedItemState;
  title: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type FeedItemPage = {
  __typename?: 'FeedItemPage';
  items: Array<FeedItem>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type FeedItemState =
  | 'DONE'
  | 'FAILED'
  | 'NEW'
  | 'QUEUED'
  | 'SKIPPED';

export type FeedKind =
  | 'GITHUB'
  | 'RSS';

export type FeedMode =
  | 'CLIP'
  | 'DOWNLOAD'
  | 'NONE';

export type FeedPreview = {
  __typename?: 'FeedPreview';
  items: Array<FeedPreviewItem>;
  kind: FeedKind;
  podcast: Scalars['Boolean']['output'];
  siteUrl: Scalars['String']['output'];
  suggestedMode: FeedMode;
  title: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type FeedPreviewItem = {
  __typename?: 'FeedPreviewItem';
  enclosureSize?: Maybe<Scalars['Int64']['output']>;
  enclosureUrl: Scalars['String']['output'];
  publishedAt?: Maybe<Scalars['Time']['output']>;
  title: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type FileCategory =
  | 'ARCHIVE'
  | 'AUDIO'
  | 'DOCUMENT'
  | 'IMAGE'
  | 'OTHER'
  | 'TEXT'
  | 'VIDEO';

export type FileRequest = {
  __typename?: 'FileRequest';
  createdAt: Scalars['Time']['output'];
  expiresAt?: Maybe<Scalars['Time']['output']>;
  fileCount: Scalars['Int']['output'];
  folder: Node;
  groupByUploader: Scalars['Boolean']['output'];
  hasPassword: Scalars['Boolean']['output'];
  id: Scalars['ID']['output'];
  lastUploadAt?: Maybe<Scalars['Time']['output']>;
  maxFileSize?: Maybe<Scalars['Int64']['output']>;
  maxFiles?: Maybe<Scalars['Int']['output']>;
  maxTotalBytes?: Maybe<Scalars['Int64']['output']>;
  newCount: Scalars['Int']['output'];
  note: Scalars['String']['output'];
  requireName: Scalars['Boolean']['output'];
  title: Scalars['String']['output'];
  token: Scalars['String']['output'];
  totalBytes: Scalars['Int64']['output'];
  uploaderCount: Scalars['Int']['output'];
};

export type FileRequestInfo = {
  __typename?: 'FileRequestInfo';
  closed: Scalars['Boolean']['output'];
  expiresAt?: Maybe<Scalars['Time']['output']>;
  maxFileSize?: Maybe<Scalars['Int64']['output']>;
  needName: Scalars['Boolean']['output'];
  needPassword: Scalars['Boolean']['output'];
  note: Scalars['String']['output'];
  title: Scalars['String']['output'];
};

export type FileRequestInput = {
  expiresAt?: InputMaybe<Scalars['Time']['input']>;
  groupByUploader?: InputMaybe<Scalars['Boolean']['input']>;
  maxFileSize?: InputMaybe<Scalars['Int64']['input']>;
  maxFiles?: InputMaybe<Scalars['Int']['input']>;
  maxTotalBytes?: InputMaybe<Scalars['Int64']['input']>;
  note?: InputMaybe<Scalars['String']['input']>;
  requireName?: InputMaybe<Scalars['Boolean']['input']>;
  title: Scalars['String']['input'];
};

export type FileRequestUpload = {
  __typename?: 'FileRequestUpload';
  createdAt: Scalars['Time']['output'];
  fileName: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  ip?: Maybe<Scalars['String']['output']>;
  node?: Maybe<Node>;
  size: Scalars['Int64']['output'];
  uploaderName: Scalars['String']['output'];
  userAgent?: Maybe<Scalars['String']['output']>;
};

export type FileRequestUploadPage = {
  __typename?: 'FileRequestUploadPage';
  items: Array<FileRequestUpload>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type FileVersion = {
  __typename?: 'FileVersion';
  downloadUrl: Scalars['String']['output'];
  id: Scalars['ID']['output'];
  mime: Scalars['String']['output'];
  replacedAt: Scalars['Time']['output'];
  savedAt: Scalars['Time']['output'];
  sha256: Scalars['String']['output'];
  size: Scalars['Int64']['output'];
};

export type FileVersionList = {
  __typename?: 'FileVersionList';
  items: Array<FileVersion>;
  keep: Scalars['Int']['output'];
  keepDays: Scalars['Int']['output'];
};

export type IdleLink = {
  __typename?: 'IdleLink';
  createdAt: Scalars['Time']['output'];
  expired: Scalars['Boolean']['output'];
  expiresAt?: Maybe<Scalars['Time']['output']>;
  hits: Scalars['Int64']['output'];
  id: Scalars['ID']['output'];
  lastHitAt?: Maybe<Scalars['Time']['output']>;
  name: Scalars['String']['output'];
  nodeId: Scalars['ID']['output'];
};

export type IdleRequest = {
  __typename?: 'IdleRequest';
  createdAt: Scalars['Time']['output'];
  expiresAt: Scalars['Time']['output'];
  folderId: Scalars['ID']['output'];
  id: Scalars['ID']['output'];
  title: Scalars['String']['output'];
};

export type IdleShare = {
  __typename?: 'IdleShare';
  createdAt: Scalars['Time']['output'];
  expired: Scalars['Boolean']['output'];
  expiresAt?: Maybe<Scalars['Time']['output']>;
  id: Scalars['ID']['output'];
  kind: NodeKind;
  lastVisitAt?: Maybe<Scalars['Time']['output']>;
  name: Scalars['String']['output'];
  nodeId: Scalars['ID']['output'];
  token: Scalars['String']['output'];
};

export type Job = {
  __typename?: 'Job';
  attempts: Scalars['Int']['output'];
  bytesDone: Scalars['Int64']['output'];
  bytesTotal?: Maybe<Scalars['Int64']['output']>;
  createdAt: Scalars['Time']['output'];
  errorCode?: Maybe<Scalars['String']['output']>;
  errorMessage?: Maybe<Scalars['String']['output']>;
  filesDone: Scalars['Int']['output'];
  filesSkipped: Scalars['Int']['output'];
  filesTotal?: Maybe<Scalars['Int']['output']>;
  finishedAt?: Maybe<Scalars['Time']['output']>;
  id: Scalars['ID']['output'];
  kind: JobKind;
  parentId?: Maybe<Scalars['ID']['output']>;
  result?: Maybe<Node>;
  source: Scalars['String']['output'];
  startedAt?: Maybe<Scalars['Time']['output']>;
  status: JobStatus;
  title: Scalars['String']['output'];
  url?: Maybe<Scalars['String']['output']>;
};

export type JobKind =
  | 'CLIP_URL'
  | 'EXTRACT_ARCHIVE'
  | 'FETCH_URL';

export type JobPage = {
  __typename?: 'JobPage';
  items: Array<Job>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type JobStatus =
  | 'CANCELED'
  | 'DONE'
  | 'FAILED'
  | 'QUEUED'
  | 'RUNNING';

export type LinkHit = {
  __typename?: 'LinkHit';
  at: Scalars['Time']['output'];
  bytes: Scalars['Int64']['output'];
  ip: Scalars['String']['output'];
  referer: Scalars['String']['output'];
  status: Scalars['Int']['output'];
  userAgent: Scalars['String']['output'];
};

export type LinkHitPage = {
  __typename?: 'LinkHitPage';
  items: Array<LinkHit>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type LinkHourStat = {
  __typename?: 'LinkHourStat';
  blocked: Scalars['Int64']['output'];
  bytes: Scalars['Int64']['output'];
  hits: Scalars['Int64']['output'];
  hour: Scalars['Time']['output'];
  ips: Scalars['Int']['output'];
};

export type LinkPrefs = {
  __typename?: 'LinkPrefs';
  allowNoReferer: Scalars['Boolean']['output'];
  dailyBytesCapDefault: Scalars['Int64']['output'];
  imageFolder: Scalars['String']['output'];
  monthlyBytesCap: Scalars['Int64']['output'];
  monthlyBytesUsed: Scalars['Int64']['output'];
  refererHosts: Array<Scalars['String']['output']>;
  stripGps: Scalars['Boolean']['output'];
};

export type LinkPrefsInput = {
  allowNoReferer: Scalars['Boolean']['input'];
  imageFolder: Scalars['String']['input'];
  refererHosts: Array<Scalars['String']['input']>;
  stripGps: Scalars['Boolean']['input'];
};

export type LinkReferer = {
  __typename?: 'LinkReferer';
  bytes: Scalars['Int64']['output'];
  hits: Scalars['Int64']['output'];
  host: Scalars['String']['output'];
};

export type LinkStatus =
  | 'ACTIVE'
  | 'EXPIRED'
  | 'PAUSED'
  | 'UNAVAILABLE';

export type LinkUsage = {
  __typename?: 'LinkUsage';
  blocked: Scalars['Int64']['output'];
  bytes: Scalars['Int64']['output'];
  hits: Scalars['Int64']['output'];
};

export type McpapiKey = {
  __typename?: 'MCPAPIKey';
  createdAt: Scalars['Time']['output'];
  id: Scalars['ID']['output'];
  lastUsedAt?: Maybe<Scalars['Time']['output']>;
  name: Scalars['String']['output'];
  scopes: Array<Scalars['String']['output']>;
};

export type McpapiKeyCreated = {
  __typename?: 'MCPAPIKeyCreated';
  credential: McpapiKey;
  token: Scalars['String']['output'];
};

export type McpAccessRoot = {
  __typename?: 'MCPAccessRoot';
  credentialId: Scalars['ID']['output'];
  credentialType: Scalars['String']['output'];
  rootId: Scalars['ID']['output'];
  rootName: Scalars['String']['output'];
};

export type McpAuditEvent = {
  __typename?: 'MCPAuditEvent';
  createdAt: Scalars['Time']['output'];
  credentialId: Scalars['ID']['output'];
  credentialType: Scalars['String']['output'];
  endpoint: Scalars['String']['output'];
  errorCode?: Maybe<Scalars['String']['output']>;
  id: Scalars['Int64']['output'];
  status: Scalars['String']['output'];
  tool: Scalars['String']['output'];
};

export type Mutation = {
  __typename?: 'Mutation';
  abortUpload: Scalars['Boolean']['output'];
  addAiModels: AiProvider;
  adminCreateAiProvider: AiProvider;
  adminCreateUser: AdminUser;
  adminPauseLink: Scalars['Boolean']['output'];
  adminResetPassword: Scalars['String']['output'];
  adminRetryFailedTasks: Scalars['Int']['output'];
  adminRevokeAllSessions: Scalars['Int']['output'];
  adminRevokeLink: Scalars['Boolean']['output'];
  adminRevokeSession: Scalars['Boolean']['output'];
  adminSetAdmin: AdminUser;
  adminSetCapability: CapabilityState;
  adminSetDisabled: AdminUser;
  adminSetQuota: AdminUser;
  adminSetSiteSettings: SiteSettings;
  answerAiRun: Scalars['Boolean']['output'];
  appendAiEntries: AiConversation;
  cancelJob: Job;
  changePassword: AuthPayload;
  checkAiProvider: AiCheckResult;
  clearFinishedJobs: Scalars['Int']['output'];
  clearNodeDescription: Node;
  clearNotifications: Scalars['Int']['output'];
  clearProgress: Scalars['Boolean']['output'];
  clearRecent: Scalars['Boolean']['output'];
  clipUrl: ClipResult;
  collectAbortUpload: Scalars['Boolean']['output'];
  collectCompleteUpload: CollectUpload;
  collectInitUpload: UploadSession;
  completeUpload: Node;
  copyNodes: Array<Node>;
  createAiConversation: AiConversation;
  createAiProvider: AiProvider;
  createAiSchedule: AiSchedule;
  createAppPassword: Scalars['String']['output'];
  createAutoRule: AutoRule;
  createFeed: Feed;
  createFileRequest: FileRequest;
  createFolder: Node;
  createLinks: Array<DirectLink>;
  createMCPAPIKey: McpapiKeyCreated;
  createNotifyChannel: NotifyChannel;
  createShare: Share;
  createTextFile: Node;
  decideOAuthAuthorization: OAuthAuthorizationResult;
  deleteAiConversation: Scalars['Boolean']['output'];
  deleteAiProvider: Scalars['Boolean']['output'];
  deleteAiSchedule: Scalars['Boolean']['output'];
  deleteAutoRule: Scalars['Boolean']['output'];
  deleteChatMessage: Scalars['Boolean']['output'];
  deleteFeed: Scalars['Boolean']['output'];
  deleteFileVersions: Scalars['Boolean']['output'];
  deleteNodes: Scalars['Boolean']['output'];
  deleteNotifyChannel: Scalars['Boolean']['output'];
  ensureChatFolder: Node;
  extractArchive: Job;
  fetchFeedItem: FeedItem;
  fetchUrls: Array<Job>;
  generateNodeDescription: NodeDescriptionDraft;
  importOpml: OpmlImportResult;
  initUpload: UploadInit;
  login: AuthPayload;
  logout: Scalars['Boolean']['output'];
  markAiConversationDirect: Scalars['Boolean']['output'];
  markAiModelsReviewed: Scalars['Boolean']['output'];
  markClipRead: Clip;
  markFileRequestSeen: Scalars['Boolean']['output'];
  markNotificationsRead: Scalars['Int']['output'];
  markOpened: Scalars['Boolean']['output'];
  moveNodes: Array<Node>;
  openFileRequest: CollectAuth;
  pauseLink: DirectLink;
  purgeFileVersions: Scalars['Int64']['output'];
  purgeNodes: Scalars['Boolean']['output'];
  purgeTrash: Scalars['Boolean']['output'];
  quickShareFolder: Node;
  refresh: AuthPayload;
  refreshAiBalance: AiProvider;
  refreshFeed: Feed;
  register: AuthPayload;
  renameNode: Node;
  renameNodes: Array<Node>;
  reorderAiModels: AiProvider;
  reorderAiProviders: Scalars['Boolean']['output'];
  requestPreview: PreviewInfo;
  requestRemux: RemuxInfo;
  restoreFileVersion: Node;
  restoreNodes: Array<Node>;
  retryJob: Job;
  revokeAppPassword: Scalars['Boolean']['output'];
  revokeFileRequest: Scalars['Boolean']['output'];
  revokeLink: Scalars['Boolean']['output'];
  revokeMCPAPIKey: Scalars['Boolean']['output'];
  revokeOAuthGrant: Scalars['Boolean']['output'];
  revokeSession: Scalars['Boolean']['output'];
  revokeShare: Scalars['Boolean']['output'];
  runAiScheduleNow: AiSchedule;
  saveProgress?: Maybe<PlayProgress>;
  saveTextFile: Node;
  sendChatMessage: ChatMessage;
  setAiConversationRunner: Scalars['Boolean']['output'];
  setAiDefaultModel: AiModelRef;
  setAiFavorites: Array<Scalars['String']['output']>;
  setAiMemory: Scalars['Boolean']['output'];
  setAiPrompt: Scalars['Boolean']['output'];
  setAiProviderState: AiProvider;
  setAiScheduleEnabled: AiSchedule;
  setAiVisionMine: AiVisionMine;
  setAiVisionSettings: AiVisionSettings;
  setAssistantAccess: AssistantAccess;
  setAutoRuleEnabled: AutoRule;
  setClipPrefs: ClipPrefs;
  setLinkPrefs: LinkPrefs;
  setMCPAccessRoot: Scalars['Boolean']['output'];
  setMyCapability: CapabilityState;
  setNodeDescription: Node;
  setShareUpload: Scalars['Boolean']['output'];
  setStarred: Array<Node>;
  shareAbortUpload: Scalars['Boolean']['output'];
  shareCompleteUpload: Node;
  shareEnsureFolder: Node;
  shareInitUpload: UploadSession;
  startAiRun: AiRun;
  stopAiRun: Scalars['Boolean']['output'];
  syncAiModels: AiProvider;
  testAiModel: AiCheckResult;
  testNotifyChannel: Scalars['Boolean']['output'];
  undoActivities: UndoResult;
  undoAutoRuleRun: UndoResult;
  updateAiConversation: AiConversation;
  updateAiModels: AiProvider;
  updateAiProvider: AiProvider;
  updateAiSchedule: AiSchedule;
  updateAutoRule: AutoRule;
  updateFeed: Feed;
  updateFileRequest: FileRequest;
  updateLink: DirectLink;
  updateNotifyChannel: NotifyChannel;
  verifySharePassword: ShareAuth;
};


export type MutationAbortUploadArgs = {
  sessionId: Scalars['ID']['input'];
};


export type MutationAddAiModelsArgs = {
  ids: Array<Scalars['String']['input']>;
  providerId: Scalars['ID']['input'];
};


export type MutationAdminCreateAiProviderArgs = {
  input: AiProviderInput;
};


export type MutationAdminCreateUserArgs = {
  password: Scalars['String']['input'];
  quotaBytes?: InputMaybe<Scalars['Int64']['input']>;
  username: Scalars['String']['input'];
};


export type MutationAdminPauseLinkArgs = {
  id: Scalars['ID']['input'];
  paused: Scalars['Boolean']['input'];
};


export type MutationAdminResetPasswordArgs = {
  userId: Scalars['ID']['input'];
};


export type MutationAdminRevokeAllSessionsArgs = {
  userId: Scalars['ID']['input'];
};


export type MutationAdminRevokeLinkArgs = {
  id: Scalars['ID']['input'];
};


export type MutationAdminRevokeSessionArgs = {
  familyId: Scalars['ID']['input'];
  userId: Scalars['ID']['input'];
};


export type MutationAdminSetAdminArgs = {
  admin: Scalars['Boolean']['input'];
  userId: Scalars['ID']['input'];
};


export type MutationAdminSetCapabilityArgs = {
  allowed: Scalars['Boolean']['input'];
  key: Capability;
  userId: Scalars['ID']['input'];
};


export type MutationAdminSetDisabledArgs = {
  disabled: Scalars['Boolean']['input'];
  userId: Scalars['ID']['input'];
};


export type MutationAdminSetQuotaArgs = {
  quotaBytes: Scalars['Int64']['input'];
  userId: Scalars['ID']['input'];
};


export type MutationAdminSetSiteSettingsArgs = {
  input: SiteSettingsInput;
};


export type MutationAnswerAiRunArgs = {
  answer: Scalars['String']['input'];
  id: Scalars['ID']['input'];
};


export type MutationAppendAiEntriesArgs = {
  conversationId: Scalars['ID']['input'];
  entries: Array<Scalars['String']['input']>;
  fromSeq: Scalars['Int']['input'];
};


export type MutationCancelJobArgs = {
  id: Scalars['ID']['input'];
};


export type MutationChangePasswordArgs = {
  newPassword: Scalars['String']['input'];
  oldPassword: Scalars['String']['input'];
};


export type MutationCheckAiProviderArgs = {
  draft?: InputMaybe<AiProviderInput>;
  id?: InputMaybe<Scalars['ID']['input']>;
};


export type MutationClearNodeDescriptionArgs = {
  nodeId: Scalars['ID']['input'];
};


export type MutationClearProgressArgs = {
  nodeId: Scalars['ID']['input'];
};


export type MutationClearRecentArgs = {
  ids?: InputMaybe<Array<Scalars['ID']['input']>>;
};


export type MutationClipUrlArgs = {
  force?: InputMaybe<Scalars['Boolean']['input']>;
  html?: InputMaybe<Scalars['String']['input']>;
  url: Scalars['String']['input'];
};


export type MutationCollectAbortUploadArgs = {
  sessionId: Scalars['ID']['input'];
};


export type MutationCollectCompleteUploadArgs = {
  etags: Array<PartEtag>;
  sessionId: Scalars['ID']['input'];
};


export type MutationCollectInitUploadArgs = {
  name: Scalars['String']['input'];
  size: Scalars['Int64']['input'];
};


export type MutationCompleteUploadArgs = {
  etags: Array<PartEtag>;
  sessionId: Scalars['ID']['input'];
};


export type MutationCopyNodesArgs = {
  ids: Array<Scalars['ID']['input']>;
  targetParentId?: InputMaybe<Scalars['ID']['input']>;
};


export type MutationCreateAiConversationArgs = {
  model?: InputMaybe<Scalars['String']['input']>;
  providerId?: InputMaybe<Scalars['ID']['input']>;
  title: Scalars['String']['input'];
};


export type MutationCreateAiProviderArgs = {
  input: AiProviderInput;
};


export type MutationCreateAiScheduleArgs = {
  input: AiScheduleInput;
};


export type MutationCreateAppPasswordArgs = {
  name: Scalars['String']['input'];
};


export type MutationCreateAutoRuleArgs = {
  input: AutoRuleInput;
};


export type MutationCreateFeedArgs = {
  input: FeedInput;
};


export type MutationCreateFileRequestArgs = {
  folderId: Scalars['ID']['input'];
  input: FileRequestInput;
  password?: InputMaybe<Scalars['String']['input']>;
};


export type MutationCreateFolderArgs = {
  name: Scalars['String']['input'];
  parentId?: InputMaybe<Scalars['ID']['input']>;
};


export type MutationCreateLinksArgs = {
  nodeIds: Array<Scalars['ID']['input']>;
};


export type MutationCreateMcpapiKeyArgs = {
  name: Scalars['String']['input'];
  scopes: Array<Scalars['String']['input']>;
};


export type MutationCreateNotifyChannelArgs = {
  input: NotifyChannelInput;
};


export type MutationCreateShareArgs = {
  allowUpload?: InputMaybe<Scalars['Boolean']['input']>;
  expiresAt?: InputMaybe<Scalars['Time']['input']>;
  nodeId: Scalars['ID']['input'];
  password?: InputMaybe<Scalars['String']['input']>;
};


export type MutationCreateTextFileArgs = {
  content?: InputMaybe<Scalars['String']['input']>;
  name: Scalars['String']['input'];
  parentId?: InputMaybe<Scalars['ID']['input']>;
};


export type MutationDecideOAuthAuthorizationArgs = {
  approved: Scalars['Boolean']['input'];
  input: OAuthAuthorizationInput;
};


export type MutationDeleteAiConversationArgs = {
  id: Scalars['ID']['input'];
};


export type MutationDeleteAiProviderArgs = {
  id: Scalars['ID']['input'];
};


export type MutationDeleteAiScheduleArgs = {
  id: Scalars['ID']['input'];
};


export type MutationDeleteAutoRuleArgs = {
  id: Scalars['ID']['input'];
};


export type MutationDeleteChatMessageArgs = {
  id: Scalars['ID']['input'];
};


export type MutationDeleteFeedArgs = {
  id: Scalars['ID']['input'];
};


export type MutationDeleteFileVersionsArgs = {
  ids: Array<Scalars['ID']['input']>;
};


export type MutationDeleteNodesArgs = {
  ids: Array<Scalars['ID']['input']>;
};


export type MutationDeleteNotifyChannelArgs = {
  id: Scalars['ID']['input'];
};


export type MutationExtractArchiveArgs = {
  base?: InputMaybe<Scalars['String']['input']>;
  nodeId: Scalars['ID']['input'];
  parentId?: InputMaybe<Scalars['ID']['input']>;
  paths?: InputMaybe<Array<Scalars['String']['input']>>;
};


export type MutationFetchFeedItemArgs = {
  itemId: Scalars['ID']['input'];
  mode: FeedMode;
};


export type MutationFetchUrlsArgs = {
  parentId?: InputMaybe<Scalars['ID']['input']>;
  urls: Array<Scalars['String']['input']>;
};


export type MutationGenerateNodeDescriptionArgs = {
  model: Scalars['String']['input'];
  nodeId: Scalars['ID']['input'];
  providerId: Scalars['ID']['input'];
};


export type MutationImportOpmlArgs = {
  opml: Scalars['String']['input'];
};


export type MutationInitUploadArgs = {
  name: Scalars['String']['input'];
  parentId?: InputMaybe<Scalars['ID']['input']>;
  replace?: InputMaybe<Scalars['Boolean']['input']>;
  sha256: Scalars['String']['input'];
  size: Scalars['Int64']['input'];
};


export type MutationLoginArgs = {
  password: Scalars['String']['input'];
  username: Scalars['String']['input'];
};


export type MutationMarkAiConversationDirectArgs = {
  id: Scalars['ID']['input'];
};


export type MutationMarkAiModelsReviewedArgs = {
  providerId: Scalars['ID']['input'];
};


export type MutationMarkClipReadArgs = {
  id: Scalars['ID']['input'];
  read?: InputMaybe<Scalars['Boolean']['input']>;
};


export type MutationMarkFileRequestSeenArgs = {
  id: Scalars['ID']['input'];
};


export type MutationMarkNotificationsReadArgs = {
  ids?: InputMaybe<Array<Scalars['ID']['input']>>;
};


export type MutationMarkOpenedArgs = {
  nodeId: Scalars['ID']['input'];
};


export type MutationMoveNodesArgs = {
  ids: Array<Scalars['ID']['input']>;
  targetParentId?: InputMaybe<Scalars['ID']['input']>;
};


export type MutationOpenFileRequestArgs = {
  password?: InputMaybe<Scalars['String']['input']>;
  token: Scalars['String']['input'];
  uploaderName?: InputMaybe<Scalars['String']['input']>;
};


export type MutationPauseLinkArgs = {
  id: Scalars['ID']['input'];
  paused: Scalars['Boolean']['input'];
};


export type MutationPurgeFileVersionsArgs = {
  nodeId?: InputMaybe<Scalars['ID']['input']>;
};


export type MutationPurgeNodesArgs = {
  ids: Array<Scalars['ID']['input']>;
};


export type MutationRefreshAiBalanceArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRefreshFeedArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRegisterArgs = {
  password: Scalars['String']['input'];
  username: Scalars['String']['input'];
};


export type MutationRenameNodeArgs = {
  id: Scalars['ID']['input'];
  name: Scalars['String']['input'];
};


export type MutationRenameNodesArgs = {
  items: Array<RenameItem>;
};


export type MutationReorderAiModelsArgs = {
  ids: Array<Scalars['String']['input']>;
  providerId: Scalars['ID']['input'];
};


export type MutationReorderAiProvidersArgs = {
  ids: Array<Scalars['ID']['input']>;
};


export type MutationRequestPreviewArgs = {
  nodeId: Scalars['ID']['input'];
};


export type MutationRequestRemuxArgs = {
  nodeId: Scalars['ID']['input'];
};


export type MutationRestoreFileVersionArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRestoreNodesArgs = {
  ids: Array<Scalars['ID']['input']>;
};


export type MutationRetryJobArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRevokeAppPasswordArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRevokeFileRequestArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRevokeLinkArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRevokeMcpapiKeyArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRevokeOAuthGrantArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRevokeSessionArgs = {
  familyId: Scalars['ID']['input'];
};


export type MutationRevokeShareArgs = {
  id: Scalars['ID']['input'];
};


export type MutationRunAiScheduleNowArgs = {
  id: Scalars['ID']['input'];
};


export type MutationSaveProgressArgs = {
  duration: Scalars['Float']['input'];
  nodeId: Scalars['ID']['input'];
  position: Scalars['Float']['input'];
};


export type MutationSaveTextFileArgs = {
  baseSha256?: InputMaybe<Scalars['String']['input']>;
  content: Scalars['String']['input'];
  nodeId: Scalars['ID']['input'];
};


export type MutationSendChatMessageArgs = {
  body?: InputMaybe<Scalars['String']['input']>;
  nodeId?: InputMaybe<Scalars['ID']['input']>;
};


export type MutationSetAiConversationRunnerArgs = {
  id: Scalars['ID']['input'];
  runner: AiRunner;
};


export type MutationSetAiDefaultModelArgs = {
  model: Scalars['String']['input'];
  providerId: Scalars['ID']['input'];
};


export type MutationSetAiFavoritesArgs = {
  keys: Array<Scalars['String']['input']>;
};


export type MutationSetAiMemoryArgs = {
  content: Scalars['String']['input'];
  name?: InputMaybe<Scalars['String']['input']>;
};


export type MutationSetAiPromptArgs = {
  content: Scalars['String']['input'];
  toolGuideEnabled: Scalars['Boolean']['input'];
};


export type MutationSetAiProviderStateArgs = {
  id: Scalars['ID']['input'];
  on: Scalars['Boolean']['input'];
};


export type MutationSetAiScheduleEnabledArgs = {
  enabled: Scalars['Boolean']['input'];
  id: Scalars['ID']['input'];
};


export type MutationSetAiVisionMineArgs = {
  enabled: Scalars['Boolean']['input'];
};


export type MutationSetAiVisionSettingsArgs = {
  input: AiVisionSettingsInput;
};


export type MutationSetAssistantAccessArgs = {
  disabled: Scalars['Boolean']['input'];
  groups: Array<AssistantGroupInput>;
};


export type MutationSetAutoRuleEnabledArgs = {
  enabled: Scalars['Boolean']['input'];
  id: Scalars['ID']['input'];
};


export type MutationSetClipPrefsArgs = {
  input: ClipPrefsInput;
};


export type MutationSetLinkPrefsArgs = {
  input: LinkPrefsInput;
};


export type MutationSetMcpAccessRootArgs = {
  credentialId: Scalars['ID']['input'];
  credentialType: Scalars['String']['input'];
  rootPath?: InputMaybe<Scalars['String']['input']>;
};


export type MutationSetMyCapabilityArgs = {
  enabled: Scalars['Boolean']['input'];
  key: Capability;
};


export type MutationSetNodeDescriptionArgs = {
  aiModel?: InputMaybe<Scalars['String']['input']>;
  expectedUpdatedAt?: InputMaybe<Scalars['Time']['input']>;
  nodeId: Scalars['ID']['input'];
  text: Scalars['String']['input'];
};


export type MutationSetShareUploadArgs = {
  allow: Scalars['Boolean']['input'];
  id: Scalars['ID']['input'];
};


export type MutationSetStarredArgs = {
  ids: Array<Scalars['ID']['input']>;
  starred: Scalars['Boolean']['input'];
};


export type MutationShareAbortUploadArgs = {
  sessionId: Scalars['ID']['input'];
};


export type MutationShareCompleteUploadArgs = {
  etags: Array<PartEtag>;
  sessionId: Scalars['ID']['input'];
};


export type MutationShareEnsureFolderArgs = {
  name: Scalars['String']['input'];
  parentId: Scalars['ID']['input'];
  uploaderName?: InputMaybe<Scalars['String']['input']>;
};


export type MutationShareInitUploadArgs = {
  name: Scalars['String']['input'];
  parentId: Scalars['ID']['input'];
  size: Scalars['Int64']['input'];
  uploaderName?: InputMaybe<Scalars['String']['input']>;
};


export type MutationStartAiRunArgs = {
  context?: InputMaybe<Scalars['String']['input']>;
  conversationId?: InputMaybe<Scalars['ID']['input']>;
  images?: InputMaybe<Array<Scalars['String']['input']>>;
  model?: InputMaybe<Scalars['String']['input']>;
  providerId: Scalars['ID']['input'];
  text: Scalars['String']['input'];
};


export type MutationStopAiRunArgs = {
  id: Scalars['ID']['input'];
};


export type MutationSyncAiModelsArgs = {
  id: Scalars['ID']['input'];
};


export type MutationTestAiModelArgs = {
  model: Scalars['String']['input'];
  providerId: Scalars['ID']['input'];
};


export type MutationTestNotifyChannelArgs = {
  id: Scalars['ID']['input'];
};


export type MutationUndoActivitiesArgs = {
  selection: UndoSelection;
};


export type MutationUndoAutoRuleRunArgs = {
  id: Scalars['ID']['input'];
};


export type MutationUpdateAiConversationArgs = {
  id: Scalars['ID']['input'];
  model?: InputMaybe<Scalars['String']['input']>;
  providerId?: InputMaybe<Scalars['ID']['input']>;
  title?: InputMaybe<Scalars['String']['input']>;
};


export type MutationUpdateAiModelsArgs = {
  changes: Array<AiModelChange>;
  providerId: Scalars['ID']['input'];
};


export type MutationUpdateAiProviderArgs = {
  id: Scalars['ID']['input'];
  input: AiProviderInput;
};


export type MutationUpdateAiScheduleArgs = {
  id: Scalars['ID']['input'];
  input: AiScheduleInput;
};


export type MutationUpdateAutoRuleArgs = {
  id: Scalars['ID']['input'];
  input: AutoRuleInput;
};


export type MutationUpdateFeedArgs = {
  id: Scalars['ID']['input'];
  input: FeedInput;
};


export type MutationUpdateFileRequestArgs = {
  id: Scalars['ID']['input'];
  input: FileRequestInput;
};


export type MutationUpdateLinkArgs = {
  id: Scalars['ID']['input'];
  input: DirectLinkInput;
};


export type MutationUpdateNotifyChannelArgs = {
  id: Scalars['ID']['input'];
  input: NotifyChannelInput;
};


export type MutationVerifySharePasswordArgs = {
  password: Scalars['String']['input'];
  token: Scalars['String']['input'];
};

export type MyAccount = {
  __typename?: 'MyAccount';
  capabilities: Array<CapabilityState>;
  createdAt: Scalars['Time']['output'];
  isAdmin: Scalars['Boolean']['output'];
  usage: AccountUsage;
  username: Scalars['String']['output'];
};

export type Node = {
  __typename?: 'Node';
  createdAt: Scalars['Time']['output'];
  deletedAt?: Maybe<Scalars['Time']['output']>;
  description?: Maybe<NodeDescription>;
  descriptionHit?: Maybe<Scalars['String']['output']>;
  downloadUrl?: Maybe<Scalars['String']['output']>;
  formerName?: Maybe<Scalars['String']['output']>;
  id: Scalars['ID']['output'];
  kind: NodeKind;
  mime?: Maybe<Scalars['String']['output']>;
  name: Scalars['String']['output'];
  openedAt?: Maybe<Scalars['Time']['output']>;
  parentId?: Maybe<Scalars['ID']['output']>;
  path?: Maybe<Scalars['String']['output']>;
  playProgress?: Maybe<PlayProgress>;
  preview: PreviewInfo;
  purgeAt?: Maybe<Scalars['Time']['output']>;
  sha256?: Maybe<Scalars['String']['output']>;
  size?: Maybe<Scalars['Int64']['output']>;
  starred: Scalars['Boolean']['output'];
  statsStale?: Maybe<Scalars['Boolean']['output']>;
  streamUrl?: Maybe<Scalars['String']['output']>;
  subtreeBytes?: Maybe<Scalars['Int64']['output']>;
  subtreeCount?: Maybe<Scalars['Int64']['output']>;
  updatedAt: Scalars['Time']['output'];
};

export type NodeDescription = {
  __typename?: 'NodeDescription';
  aiModel?: Maybe<Scalars['String']['output']>;
  source: NodeDescriptionSource;
  text: Scalars['String']['output'];
  updatedAt: Scalars['Time']['output'];
};

export type NodeDescriptionDraft = {
  __typename?: 'NodeDescriptionDraft';
  basis: Scalars['String']['output'];
  cost?: Maybe<AiMoney>;
  inputTokens: Scalars['Int64']['output'];
  model: Scalars['String']['output'];
  outputTokens: Scalars['Int64']['output'];
  providerId: Scalars['ID']['output'];
  text: Scalars['String']['output'];
};

export type NodeDescriptionSource =
  | 'AI'
  | 'MANUAL';

export type NodeKind =
  | 'FILE'
  | 'FOLDER';

export type NodeNameEntry = {
  __typename?: 'NodeNameEntry';
  at: Scalars['Time']['output'];
  kind: Scalars['String']['output'];
  name: Scalars['String']['output'];
};

export type NodeOrder =
  | 'NAME'
  | 'SIZE'
  | 'UPDATED_AT';

export type NodePage = {
  __typename?: 'NodePage';
  items: Array<Node>;
  nextCursor?: Maybe<Scalars['String']['output']>;
  total: Scalars['Int']['output'];
};

export type Notification = {
  __typename?: 'Notification';
  body: Scalars['String']['output'];
  count: Scalars['Int']['output'];
  createdAt: Scalars['Time']['output'];
  id: Scalars['ID']['output'];
  kind: Scalars['String']['output'];
  level: NotificationLevel;
  read: Scalars['Boolean']['output'];
  target?: Maybe<NotificationTarget>;
  title: Scalars['String']['output'];
  updatedAt: Scalars['Time']['output'];
};

export type NotificationLevel =
  | 'ALERT'
  | 'INFO'
  | 'WARN';

export type NotificationPage = {
  __typename?: 'NotificationPage';
  items: Array<Notification>;
  nextCursor?: Maybe<Scalars['String']['output']>;
};

export type NotificationTarget = {
  __typename?: 'NotificationTarget';
  id?: Maybe<Scalars['ID']['output']>;
  kind: NotificationTargetKind;
  parentId?: Maybe<Scalars['ID']['output']>;
};

export type NotificationTargetKind =
  | 'ACTIVITY'
  | 'ADMIN'
  | 'ASSISTANT'
  | 'CREDENTIALS'
  | 'FEED'
  | 'FILE_REQUEST'
  | 'JOBS'
  | 'LINK'
  | 'NODE'
  | 'SESSIONS';

export type NotifyChannel = {
  __typename?: 'NotifyChannel';
  createdAt: Scalars['Time']['output'];
  enabled: Scalars['Boolean']['output'];
  events: Array<Scalars['String']['output']>;
  hasSecret: Scalars['Boolean']['output'];
  id: Scalars['ID']['output'];
  kind: NotifyChannelKind;
  lastError?: Maybe<Scalars['String']['output']>;
  lastErrorAt?: Maybe<Scalars['Time']['output']>;
  lastOkAt?: Maybe<Scalars['Time']['output']>;
  name: Scalars['String']['output'];
  secretHint: Scalars['String']['output'];
  topic: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type NotifyChannelInput = {
  enabled: Scalars['Boolean']['input'];
  events: Array<Scalars['String']['input']>;
  kind: NotifyChannelKind;
  name: Scalars['String']['input'];
  secret?: InputMaybe<Scalars['String']['input']>;
  topic?: InputMaybe<Scalars['String']['input']>;
  url?: InputMaybe<Scalars['String']['input']>;
};

export type NotifyChannelKind =
  | 'BARK'
  | 'NTFY'
  | 'TELEGRAM'
  | 'WEBHOOK';

export type NotifyEventKind = {
  __typename?: 'NotifyEventKind';
  adminOnly: Scalars['Boolean']['output'];
  defaultPush: Scalars['Boolean']['output'];
  kind: Scalars['String']['output'];
  label: Scalars['String']['output'];
};

export type OAuthAuthorizationInput = {
  clientId: Scalars['String']['input'];
  codeChallenge: Scalars['String']['input'];
  codeChallengeMethod: Scalars['String']['input'];
  redirectUri: Scalars['String']['input'];
  responseType: Scalars['String']['input'];
  scope?: InputMaybe<Scalars['String']['input']>;
  state?: InputMaybe<Scalars['String']['input']>;
};

export type OAuthAuthorizationRequest = {
  __typename?: 'OAuthAuthorizationRequest';
  clientName: Scalars['String']['output'];
  scopes: Array<Scalars['String']['output']>;
};

export type OAuthAuthorizationResult = {
  __typename?: 'OAuthAuthorizationResult';
  redirectUrl: Scalars['String']['output'];
};

export type OAuthGrant = {
  __typename?: 'OAuthGrant';
  clientId: Scalars['String']['output'];
  clientName: Scalars['String']['output'];
  createdAt: Scalars['Time']['output'];
  id: Scalars['ID']['output'];
  scopes: Array<Scalars['String']['output']>;
  updatedAt: Scalars['Time']['output'];
};

export type OpmlFailure = {
  __typename?: 'OpmlFailure';
  reason: Scalars['String']['output'];
  url: Scalars['String']['output'];
};

export type OpmlImportResult = {
  __typename?: 'OpmlImportResult';
  added: Scalars['Int']['output'];
  existed: Scalars['Int']['output'];
  failed: Array<OpmlFailure>;
};

export type PartEtag = {
  etag: Scalars['String']['input'];
  partNumber: Scalars['Int']['input'];
};

export type PartUrl = {
  __typename?: 'PartUrl';
  partNumber: Scalars['Int']['output'];
  url: Scalars['String']['output'];
};

export type PlayProgress = {
  __typename?: 'PlayProgress';
  duration: Scalars['Float']['output'];
  finished: Scalars['Boolean']['output'];
  position: Scalars['Float']['output'];
  updatedAt: Scalars['Time']['output'];
};

export type PreviewInfo = {
  __typename?: 'PreviewInfo';
  contentUrl?: Maybe<Scalars['String']['output']>;
  durationSec?: Maybe<Scalars['Int']['output']>;
  kind: PreviewKind;
  largeUrl?: Maybe<Scalars['String']['output']>;
  markdown: Scalars['Boolean']['output'];
  remux?: Maybe<RemuxInfo>;
  status?: Maybe<TaskStatus>;
  subtitles: Array<SubtitleTrack>;
  thumbUrl?: Maybe<Scalars['String']['output']>;
};

export type PreviewKind =
  | 'ARCHIVE'
  | 'AUDIO'
  | 'IMAGE'
  | 'NATIVE_PDF'
  | 'NONE'
  | 'OFFICE'
  | 'PDF'
  | 'TEXT'
  | 'VIDEO';

export type Query = {
  __typename?: 'Query';
  activities: ActivityPage;
  activityActors: Array<ActivityActorSummary>;
  adminAiProviders: Array<AiProvider>;
  adminAuditLog: AuditPage;
  adminBackup: AdminBackup;
  adminLinkStats: AdminLinkStats;
  adminOverview: AdminOverview;
  adminSiteSettings: SiteSettings;
  adminStorage: AdminStorage;
  adminUsage: SiteUsage;
  adminUserDetail: AdminUserDetail;
  adminUserList: AdminUserPage;
  adminUsers: Array<AdminUser>;
  aiConversation: AiConversation;
  aiConversations: Array<AiConversation>;
  aiDefaultModel?: Maybe<AiModelRef>;
  aiEntries: Array<Scalars['String']['output']>;
  aiFavorites: Array<Scalars['String']['output']>;
  aiMemory: Scalars['String']['output'];
  aiPrompt: AiPrompt;
  aiProvider: AiProvider;
  aiProviderKey: Scalars['String']['output'];
  aiProviders: Array<AiProvider>;
  aiRun?: Maybe<AiRun>;
  aiRunAvailable: Scalars['Boolean']['output'];
  aiSchedules: Array<AiSchedule>;
  aiUsageReport: Array<AiUsageRow>;
  aiVisionMine: AiVisionMine;
  aiVisionSettings: AiVisionSettings;
  appPasswords: Array<AppPassword>;
  archiveEntries: ArchiveEntryPage;
  archiveInfo: ArchiveInfo;
  assistantAccess: AssistantAccess;
  autoRuleRuns: AutoRuleRunPage;
  autoRules: Array<AutoRule>;
  chatFolder?: Maybe<Node>;
  chatMessages: Array<ChatMessage>;
  children: NodePage;
  clip: Clip;
  clipPrefs: ClipPrefs;
  clipSites: Array<ClipSite>;
  clips: ClipPage;
  collectMyUploads: Array<CollectUpload>;
  collectUploadSession: UploadSession;
  exportOpml: Scalars['String']['output'];
  feed: Feed;
  feedItems: FeedItemPage;
  feeds: Array<Feed>;
  fetchEnabled: Scalars['Boolean']['output'];
  fileRequestInfo: FileRequestInfo;
  fileRequestUploads: FileRequestUploadPage;
  fileVersions: FileVersionList;
  job: Job;
  link: DirectLink;
  linkHits: LinkHitPage;
  linkPrefs: LinkPrefs;
  linkReferers: Array<LinkReferer>;
  linkStats: Array<LinkHourStat>;
  linksEnabled: Scalars['Boolean']['output'];
  mcpAPIKeys: Array<McpapiKey>;
  mcpAccessRoots: Array<McpAccessRoot>;
  mcpAudit: Array<McpAuditEvent>;
  me: User;
  myAccount: MyAccount;
  myAuditLog: AuditPage;
  myFileRequests: Array<FileRequest>;
  myJobs: JobPage;
  myLinks: DirectLinkPage;
  myShares: Array<Share>;
  node: Node;
  nodeClip?: Maybe<Clip>;
  nodeLink?: Maybe<DirectLink>;
  nodeNameHistory: Array<NodeNameEntry>;
  nodesByIds: Array<Node>;
  nodesByPaths: Array<Node>;
  notifications: NotificationPage;
  notifyChannels: Array<NotifyChannel>;
  notifyEventKinds: Array<NotifyEventKind>;
  oauthAuthorizationRequest: OAuthAuthorizationRequest;
  oauthGrants: Array<OAuthGrant>;
  playlist: Array<Node>;
  previewAutoRule: AutoRulePreview;
  previewFeed: FeedPreview;
  recentFiles: Array<Node>;
  recentPlays: Array<RecentPlay>;
  recognizedText?: Maybe<Scalars['String']['output']>;
  searchContent: ContentHitPage;
  searchNodes: NodePage;
  sessions: Array<Session>;
  shareInfo: ShareInfo;
  shareRoot: Node;
  shareUploadSession: UploadSession;
  shareVisits: Array<ShareVisit>;
  spaceDuplicates: DuplicatePage;
  spaceEmptyFolders: Array<SpaceFile>;
  spaceFolders: SpaceFolderLevel;
  spaceIdle: SpaceIdle;
  spaceLargeFiles: Array<SpaceFile>;
  spaceOverview: SpaceOverview;
  spaceStaleFiles: Array<SpaceFile>;
  starredNodes: Array<Node>;
  textFile: TextFile;
  trash: NodePage;
  undoPreview: UndoResult;
  uploadSession: UploadSession;
};


export type QueryActivitiesArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<ActivityFilter>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryAdminAuditLogArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<AuditFilter>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryAdminUsageArgs = {
  days?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryAdminUserDetailArgs = {
  id: Scalars['ID']['input'];
};


export type QueryAdminUserListArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<AdminUserFilter>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryAiConversationArgs = {
  id: Scalars['ID']['input'];
};


export type QueryAiConversationsArgs = {
  before?: InputMaybe<Scalars['Time']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryAiEntriesArgs = {
  conversationId: Scalars['ID']['input'];
  fromSeq?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryAiMemoryArgs = {
  name?: InputMaybe<Scalars['String']['input']>;
};


export type QueryAiProviderArgs = {
  id: Scalars['ID']['input'];
};


export type QueryAiProviderKeyArgs = {
  id: Scalars['ID']['input'];
};


export type QueryAiRunArgs = {
  conversationId: Scalars['ID']['input'];
};


export type QueryAiUsageReportArgs = {
  days?: InputMaybe<Scalars['Int']['input']>;
  providerId: Scalars['ID']['input'];
};


export type QueryArchiveEntriesArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  nodeId: Scalars['ID']['input'];
  path?: InputMaybe<Scalars['String']['input']>;
};


export type QueryArchiveInfoArgs = {
  nodeId: Scalars['ID']['input'];
};


export type QueryAutoRuleRunsArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  ruleId?: InputMaybe<Scalars['ID']['input']>;
};


export type QueryChatMessagesArgs = {
  after?: InputMaybe<Scalars['ID']['input']>;
  before?: InputMaybe<Scalars['ID']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  query?: InputMaybe<Scalars['String']['input']>;
};


export type QueryChildrenArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  desc?: InputMaybe<Scalars['Boolean']['input']>;
  order?: InputMaybe<NodeOrder>;
  parentId?: InputMaybe<Scalars['ID']['input']>;
};


export type QueryClipArgs = {
  id: Scalars['ID']['input'];
};


export type QueryClipsArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  site?: InputMaybe<Scalars['String']['input']>;
  unreadOnly?: InputMaybe<Scalars['Boolean']['input']>;
};


export type QueryCollectUploadSessionArgs = {
  id: Scalars['ID']['input'];
};


export type QueryFeedArgs = {
  id: Scalars['ID']['input'];
};


export type QueryFeedItemsArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  feedId: Scalars['ID']['input'];
};


export type QueryFileRequestInfoArgs = {
  token: Scalars['String']['input'];
};


export type QueryFileRequestUploadsArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['ID']['input'];
};


export type QueryFileVersionsArgs = {
  nodeId: Scalars['ID']['input'];
};


export type QueryJobArgs = {
  id: Scalars['ID']['input'];
};


export type QueryLinkArgs = {
  id: Scalars['ID']['input'];
};


export type QueryLinkHitsArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  id: Scalars['ID']['input'];
};


export type QueryLinkReferersArgs = {
  days?: InputMaybe<Scalars['Int']['input']>;
  id: Scalars['ID']['input'];
};


export type QueryLinkStatsArgs = {
  hours?: InputMaybe<Scalars['Int']['input']>;
  id: Scalars['ID']['input'];
};


export type QueryMcpAuditArgs = {
  beforeId?: InputMaybe<Scalars['Int64']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryMyAuditLogArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryMyJobsArgs = {
  active?: InputMaybe<Scalars['Boolean']['input']>;
  cursor?: InputMaybe<Scalars['String']['input']>;
};


export type QueryMyLinksArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
};


export type QueryNodeArgs = {
  id: Scalars['ID']['input'];
};


export type QueryNodeClipArgs = {
  nodeId: Scalars['ID']['input'];
};


export type QueryNodeLinkArgs = {
  nodeId: Scalars['ID']['input'];
};


export type QueryNodeNameHistoryArgs = {
  nodeId: Scalars['ID']['input'];
};


export type QueryNodesByIdsArgs = {
  ids: Array<Scalars['ID']['input']>;
};


export type QueryNodesByPathsArgs = {
  paths: Array<Scalars['String']['input']>;
};


export type QueryNotificationsArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  unreadOnly?: InputMaybe<Scalars['Boolean']['input']>;
};


export type QueryOauthAuthorizationRequestArgs = {
  input: OAuthAuthorizationInput;
};


export type QueryPlaylistArgs = {
  nodeId: Scalars['ID']['input'];
};


export type QueryPreviewAutoRuleArgs = {
  input?: InputMaybe<AutoRuleInput>;
  nodeId: Scalars['ID']['input'];
  ruleId?: InputMaybe<Scalars['ID']['input']>;
};


export type QueryPreviewFeedArgs = {
  assetPattern?: InputMaybe<Scalars['String']['input']>;
  prerelease?: InputMaybe<Scalars['Boolean']['input']>;
  url: Scalars['String']['input'];
};


export type QueryRecentFilesArgs = {
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryRecentPlaysArgs = {
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QueryRecognizedTextArgs = {
  nodeId: Scalars['ID']['input'];
};


export type QuerySearchContentArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<SearchFilter>;
  q: Scalars['String']['input'];
};


export type QuerySearchNodesArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<SearchFilter>;
  q: Scalars['String']['input'];
};


export type QueryShareInfoArgs = {
  token: Scalars['String']['input'];
};


export type QueryShareUploadSessionArgs = {
  id: Scalars['ID']['input'];
};


export type QueryShareVisitsArgs = {
  limit?: InputMaybe<Scalars['Int']['input']>;
  shareId: Scalars['ID']['input'];
};


export type QuerySpaceDuplicatesArgs = {
  limit?: InputMaybe<Scalars['Int']['input']>;
  offset?: InputMaybe<Scalars['Int']['input']>;
};


export type QuerySpaceEmptyFoldersArgs = {
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QuerySpaceFoldersArgs = {
  parentId?: InputMaybe<Scalars['ID']['input']>;
};


export type QuerySpaceLargeFilesArgs = {
  category?: InputMaybe<FileCategory>;
  limit?: InputMaybe<Scalars['Int']['input']>;
};


export type QuerySpaceStaleFilesArgs = {
  days?: InputMaybe<Scalars['Int']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
  minSize?: InputMaybe<Scalars['Int64']['input']>;
};


export type QueryTextFileArgs = {
  nodeId: Scalars['ID']['input'];
};


export type QueryTrashArgs = {
  cursor?: InputMaybe<Scalars['String']['input']>;
};


export type QueryUndoPreviewArgs = {
  selection: UndoSelection;
};


export type QueryUploadSessionArgs = {
  id: Scalars['ID']['input'];
};

export type RecentPlay = {
  __typename?: 'RecentPlay';
  node: Node;
  progress: PlayProgress;
};

export type RemuxInfo = {
  __typename?: 'RemuxInfo';
  direct: Scalars['Boolean']['output'];
  message?: Maybe<Scalars['String']['output']>;
  progress?: Maybe<Scalars['Float']['output']>;
  status: RemuxStatus;
  subtitles: Array<EmbeddedSubtitle>;
  url?: Maybe<Scalars['String']['output']>;
};

export type RemuxStatus =
  | 'DONE'
  | 'FAILED'
  | 'NONE'
  | 'QUEUED'
  | 'RUNNING'
  | 'UNAVAILABLE'
  | 'UNSUPPORTED';

export type RenameItem = {
  id: Scalars['ID']['input'];
  name: Scalars['String']['input'];
};

export type SearchFilter = {
  folderId?: InputMaybe<Scalars['ID']['input']>;
  maxSize?: InputMaybe<Scalars['Int64']['input']>;
  minSize?: InputMaybe<Scalars['Int64']['input']>;
  modifiedAfter?: InputMaybe<Scalars['Time']['input']>;
  modifiedBefore?: InputMaybe<Scalars['Time']['input']>;
  order?: InputMaybe<SearchOrder>;
  types?: InputMaybe<Array<SearchType>>;
};

export type SearchOrder =
  | 'NAME'
  | 'SIZE'
  | 'UPDATED';

export type SearchType =
  | 'ARCHIVE'
  | 'AUDIO'
  | 'DOCUMENT'
  | 'FOLDER'
  | 'IMAGE'
  | 'OTHER'
  | 'TEXT'
  | 'VIDEO';

export type Session = {
  __typename?: 'Session';
  active: Scalars['Boolean']['output'];
  createdAt: Scalars['Time']['output'];
  current: Scalars['Boolean']['output'];
  familyId: Scalars['ID']['output'];
  ip: Scalars['String']['output'];
  lastSeenAt: Scalars['Time']['output'];
  revokedAt?: Maybe<Scalars['Time']['output']>;
  userAgent: Scalars['String']['output'];
};

export type Share = {
  __typename?: 'Share';
  allowUpload: Scalars['Boolean']['output'];
  createdAt: Scalars['Time']['output'];
  expiresAt?: Maybe<Scalars['Time']['output']>;
  hasPassword: Scalars['Boolean']['output'];
  id: Scalars['ID']['output'];
  node: Node;
  token: Scalars['String']['output'];
  visitStats: ShareVisitStats;
};

export type ShareAuth = {
  __typename?: 'ShareAuth';
  accessToken: Scalars['String']['output'];
};

export type ShareInfo = {
  __typename?: 'ShareInfo';
  allowUpload: Scalars['Boolean']['output'];
  expired: Scalars['Boolean']['output'];
  expiresAt?: Maybe<Scalars['Time']['output']>;
  fileCount?: Maybe<Scalars['Int64']['output']>;
  kind: NodeKind;
  name: Scalars['String']['output'];
  needPassword: Scalars['Boolean']['output'];
  size?: Maybe<Scalars['Int64']['output']>;
  token: Scalars['String']['output'];
};

export type ShareVisit = {
  __typename?: 'ShareVisit';
  createdAt: Scalars['Time']['output'];
  detail?: Maybe<Scalars['String']['output']>;
  ip?: Maybe<Scalars['String']['output']>;
  kind: Scalars['String']['output'];
  userAgent?: Maybe<Scalars['String']['output']>;
};

export type ShareVisitStats = {
  __typename?: 'ShareVisitStats';
  downloadCount: Scalars['Int64']['output'];
  lastVisitAt?: Maybe<Scalars['Time']['output']>;
  lastVisitKind?: Maybe<Scalars['String']['output']>;
  uploadCount: Scalars['Int64']['output'];
  verifyCount: Scalars['Int64']['output'];
};

export type SiteSettings = {
  __typename?: 'SiteSettings';
  aiDescribe: Scalars['Boolean']['output'];
  autoRename: Scalars['Boolean']['output'];
};

export type SiteSettingsInput = {
  aiDescribe?: InputMaybe<Scalars['Boolean']['input']>;
  autoRename?: InputMaybe<Scalars['Boolean']['input']>;
};

export type SiteUsage = {
  __typename?: 'SiteUsage';
  adminCount: Scalars['Int']['output'];
  aiByPurpose: Array<AiPurposeUsage>;
  aiCost: Array<AiMoney>;
  aiDays: Scalars['Int']['output'];
  aiInputTokens: Scalars['Int64']['output'];
  aiOutputTokens: Scalars['Int64']['output'];
  aiRequests: Scalars['Int']['output'];
  blobBytes: Scalars['Int64']['output'];
  disabledCount: Scalars['Int']['output'];
  fileCount: Scalars['Int']['output'];
  folderCount: Scalars['Int']['output'];
  quotaBytes: Scalars['Int64']['output'];
  topAi: Array<UserAiUsage>;
  topStorage: Array<AdminUser>;
  usedBytes: Scalars['Int64']['output'];
  userCount: Scalars['Int']['output'];
};

export type SpaceCategory = {
  __typename?: 'SpaceCategory';
  bytes: Scalars['Int64']['output'];
  category: FileCategory;
  files: Scalars['Int64']['output'];
};

export type SpaceFile = {
  __typename?: 'SpaceFile';
  category?: Maybe<FileCategory>;
  node: Node;
  path: Scalars['String']['output'];
};

export type SpaceFolderLevel = {
  __typename?: 'SpaceFolderLevel';
  folders: Array<Node>;
  looseBytes: Scalars['Int64']['output'];
  looseFiles: Scalars['Int64']['output'];
  path: Scalars['String']['output'];
};

export type SpaceIdle = {
  __typename?: 'SpaceIdle';
  links: Array<IdleLink>;
  requests: Array<IdleRequest>;
  shares: Array<IdleShare>;
};

export type SpaceOverview = {
  __typename?: 'SpaceOverview';
  byType: Array<SpaceCategory>;
  duplicateBytes: Scalars['Int64']['output'];
  duplicateGroups: Scalars['Int64']['output'];
  quotaBytes: Scalars['Int64']['output'];
  trashBytes: Scalars['Int64']['output'];
  trashFiles: Scalars['Int64']['output'];
  usedBytes: Scalars['Int64']['output'];
  versionBytes: Scalars['Int64']['output'];
  versionFiles: Scalars['Int64']['output'];
};

export type SubtitleTrack = {
  __typename?: 'SubtitleTrack';
  default: Scalars['Boolean']['output'];
  label: Scalars['String']['output'];
  lang: Scalars['String']['output'];
  name: Scalars['String']['output'];
  nodeId: Scalars['ID']['output'];
};

export type TaskCount = {
  __typename?: 'TaskCount';
  count: Scalars['Int']['output'];
  status: Scalars['String']['output'];
};

export type TaskStatus =
  | 'DONE'
  | 'FAILED'
  | 'PENDING'
  | 'RUNNING'
  | 'UNAVAILABLE';

export type TextFile = {
  __typename?: 'TextFile';
  content: Scalars['String']['output'];
  sha256: Scalars['String']['output'];
  size: Scalars['Int64']['output'];
};

export type TextRange = {
  __typename?: 'TextRange';
  length: Scalars['Int']['output'];
  start: Scalars['Int']['output'];
};

export type UndoItem = {
  __typename?: 'UndoItem';
  activity: Activity;
  ok: Scalars['Boolean']['output'];
  reason?: Maybe<Scalars['String']['output']>;
};

export type UndoResult = {
  __typename?: 'UndoResult';
  done: Scalars['Int']['output'];
  failed: Scalars['Int']['output'];
  items: Array<UndoItem>;
};

export type UndoSelection = {
  batchId?: InputMaybe<Scalars['ID']['input']>;
  filter?: InputMaybe<ActivityFilter>;
  ids?: InputMaybe<Array<Scalars['ID']['input']>>;
};

export type UploadInit = {
  __typename?: 'UploadInit';
  instant: Scalars['Boolean']['output'];
  node?: Maybe<Node>;
  session?: Maybe<UploadSession>;
};

export type UploadSession = {
  __typename?: 'UploadSession';
  expiresAt: Scalars['Time']['output'];
  id: Scalars['ID']['output'];
  partSize: Scalars['Int']['output'];
  partUrls: Array<PartUrl>;
  status: Scalars['String']['output'];
  uploadedParts: Array<Scalars['Int']['output']>;
};

export type User = {
  __typename?: 'User';
  id: Scalars['ID']['output'];
  isAdmin: Scalars['Boolean']['output'];
  quotaBytes: Scalars['Int64']['output'];
  unreadNotifications: Scalars['Int']['output'];
  usedBytes: Scalars['Int64']['output'];
  username: Scalars['String']['output'];
};

export type UserAiUsage = {
  __typename?: 'UserAiUsage';
  cost: Array<AiMoney>;
  inputTokens: Scalars['Int64']['output'];
  outputTokens: Scalars['Int64']['output'];
  requests: Scalars['Int']['output'];
  user: AdminUser;
};

export type CapabilityFieldsFragment = { __typename?: 'CapabilityState', key: Capability, label: string, siteEnabled: boolean, accountAllowed: boolean, selfEnabled?: boolean | null, effective: boolean, reason: string };

export type AccountUsageFieldsFragment = { __typename?: 'AccountUsage', quotaBytes: number, usedBytes: number, fileCount: number, folderCount: number, trashCount: number, trashBytes: number, shareCount: number, linkCount: number, aiDays: number, aiRequests: number, aiInputTokens: number, aiOutputTokens: number, aiTokensToday: number, aiCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }>, aiByPurpose: Array<{ __typename?: 'AiPurposeUsage', purpose: string, requests: number, inputTokens: number, outputTokens: number, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> }> };

export type AuditEntryFieldsFragment = { __typename?: 'AuditEntry', id: string, at: string, actorId?: string | null, actorName: string, via: string, action: AuditAction, targetKind: string, targetId?: string | null, targetName: string, changes: string, summary: string, ip: string };

export type MyAccountQueryVariables = Exact<{ [key: string]: never; }>;


export type MyAccountQuery = { __typename?: 'Query', myAccount: { __typename?: 'MyAccount', username: string, isAdmin: boolean, createdAt: string, usage: { __typename?: 'AccountUsage', quotaBytes: number, usedBytes: number, fileCount: number, folderCount: number, trashCount: number, trashBytes: number, shareCount: number, linkCount: number, aiDays: number, aiRequests: number, aiInputTokens: number, aiOutputTokens: number, aiTokensToday: number, aiCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }>, aiByPurpose: Array<{ __typename?: 'AiPurposeUsage', purpose: string, requests: number, inputTokens: number, outputTokens: number, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> }> }, capabilities: Array<{ __typename?: 'CapabilityState', key: Capability, label: string, siteEnabled: boolean, accountAllowed: boolean, selfEnabled?: boolean | null, effective: boolean, reason: string }> } };

export type MyAuditLogQueryVariables = Exact<{
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type MyAuditLogQuery = { __typename?: 'Query', myAuditLog: { __typename?: 'AuditPage', nextCursor?: string | null, items: Array<{ __typename?: 'AuditEntry', id: string, at: string, actorId?: string | null, actorName: string, via: string, action: AuditAction, targetKind: string, targetId?: string | null, targetName: string, changes: string, summary: string, ip: string }> } };

export type SetMyCapabilityMutationVariables = Exact<{
  key: Capability;
  enabled: Scalars['Boolean']['input'];
}>;


export type SetMyCapabilityMutation = { __typename?: 'Mutation', setMyCapability: { __typename?: 'CapabilityState', key: Capability, label: string, siteEnabled: boolean, accountAllowed: boolean, selfEnabled?: boolean | null, effective: boolean, reason: string } };

export type ActivityFieldsFragment = { __typename?: 'Activity', id: string, at: string, batchId: string, action: ActivityAction, nodeId?: string | null, nodeKind?: NodeKind | null, name: string, parentPath: string, fromPath?: string | null, toPath?: string | null, oldName?: string | null, newName?: string | null, files: number, bytes: number, note?: string | null, undoOf?: string | null, undoneAt?: string | null, undoable: boolean, actor: { __typename?: 'ActivityActor', kind: ActorKind, ref: string, label: string }, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null };

export type ActivitiesQueryVariables = Exact<{
  filter?: InputMaybe<ActivityFilter>;
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type ActivitiesQuery = { __typename?: 'Query', activities: { __typename?: 'ActivityPage', nextCursor?: string | null, items: Array<{ __typename?: 'Activity', id: string, at: string, batchId: string, action: ActivityAction, nodeId?: string | null, nodeKind?: NodeKind | null, name: string, parentPath: string, fromPath?: string | null, toPath?: string | null, oldName?: string | null, newName?: string | null, files: number, bytes: number, note?: string | null, undoOf?: string | null, undoneAt?: string | null, undoable: boolean, actor: { __typename?: 'ActivityActor', kind: ActorKind, ref: string, label: string }, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null }> } };

export type ActivityActorsQueryVariables = Exact<{ [key: string]: never; }>;


export type ActivityActorsQuery = { __typename?: 'Query', activityActors: Array<{ __typename?: 'ActivityActorSummary', total: number, lastAt: string, actor: { __typename?: 'ActivityActor', kind: ActorKind, ref: string, label: string } }> };

export type UndoResultFieldsFragment = { __typename?: 'UndoResult', done: number, failed: number, items: Array<{ __typename?: 'UndoItem', ok: boolean, reason?: string | null, activity: { __typename?: 'Activity', id: string, at: string, batchId: string, action: ActivityAction, nodeId?: string | null, nodeKind?: NodeKind | null, name: string, parentPath: string, fromPath?: string | null, toPath?: string | null, oldName?: string | null, newName?: string | null, files: number, bytes: number, note?: string | null, undoOf?: string | null, undoneAt?: string | null, undoable: boolean, actor: { __typename?: 'ActivityActor', kind: ActorKind, ref: string, label: string }, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null } }> };

export type UndoPreviewQueryVariables = Exact<{
  selection: UndoSelection;
}>;


export type UndoPreviewQuery = { __typename?: 'Query', undoPreview: { __typename?: 'UndoResult', done: number, failed: number, items: Array<{ __typename?: 'UndoItem', ok: boolean, reason?: string | null, activity: { __typename?: 'Activity', id: string, at: string, batchId: string, action: ActivityAction, nodeId?: string | null, nodeKind?: NodeKind | null, name: string, parentPath: string, fromPath?: string | null, toPath?: string | null, oldName?: string | null, newName?: string | null, files: number, bytes: number, note?: string | null, undoOf?: string | null, undoneAt?: string | null, undoable: boolean, actor: { __typename?: 'ActivityActor', kind: ActorKind, ref: string, label: string }, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null } }> } };

export type UndoActivitiesMutationVariables = Exact<{
  selection: UndoSelection;
}>;


export type UndoActivitiesMutation = { __typename?: 'Mutation', undoActivities: { __typename?: 'UndoResult', done: number, failed: number, items: Array<{ __typename?: 'UndoItem', ok: boolean, reason?: string | null, activity: { __typename?: 'Activity', id: string, at: string, batchId: string, action: ActivityAction, nodeId?: string | null, nodeKind?: NodeKind | null, name: string, parentPath: string, fromPath?: string | null, toPath?: string | null, oldName?: string | null, newName?: string | null, files: number, bytes: number, note?: string | null, undoOf?: string | null, undoneAt?: string | null, undoable: boolean, actor: { __typename?: 'ActivityActor', kind: ActorKind, ref: string, label: string }, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null } }> } };

export type AdminUsersQueryVariables = Exact<{ [key: string]: never; }>;


export type AdminUsersQuery = { __typename?: 'Query', adminUsers: Array<{ __typename?: 'AdminUser', id: string, username: string, isAdmin: boolean, disabled: boolean, quotaBytes: number, usedBytes: number, aiTokensToday: number, createdAt: string }> };

export type AdminOverviewQueryVariables = Exact<{ [key: string]: never; }>;


export type AdminOverviewQuery = { __typename?: 'Query', adminOverview: { __typename?: 'AdminOverview', userCount: number, totalUsedBytes: number, blobCount: number, blobBytes: number, taskCounts: Array<{ __typename?: 'TaskCount', status: string, count: number }>, contentIndex: { __typename?: 'ContentIndexStats', enabled: boolean, done: number, empty: number, truncated: number, unsupported: number, failed: number, pending: number, textBytes: number } } };

export type AdminCreateUserMutationVariables = Exact<{
  username: Scalars['String']['input'];
  password: Scalars['String']['input'];
  quotaBytes?: InputMaybe<Scalars['Int64']['input']>;
}>;


export type AdminCreateUserMutation = { __typename?: 'Mutation', adminCreateUser: { __typename?: 'AdminUser', id: string, username: string, disabled: boolean, quotaBytes: number, usedBytes: number } };

export type AdminSetQuotaMutationVariables = Exact<{
  userId: Scalars['ID']['input'];
  quotaBytes: Scalars['Int64']['input'];
}>;


export type AdminSetQuotaMutation = { __typename?: 'Mutation', adminSetQuota: { __typename?: 'AdminUser', id: string, quotaBytes: number } };

export type AdminSetDisabledMutationVariables = Exact<{
  userId: Scalars['ID']['input'];
  disabled: Scalars['Boolean']['input'];
}>;


export type AdminSetDisabledMutation = { __typename?: 'Mutation', adminSetDisabled: { __typename?: 'AdminUser', id: string, disabled: boolean } };

export type AdminResetPasswordMutationVariables = Exact<{
  userId: Scalars['ID']['input'];
}>;


export type AdminResetPasswordMutation = { __typename?: 'Mutation', adminResetPassword: string };

export type AdminRetryFailedTasksMutationVariables = Exact<{ [key: string]: never; }>;


export type AdminRetryFailedTasksMutation = { __typename?: 'Mutation', adminRetryFailedTasks: number };

export type AdminBackupQueryVariables = Exact<{ [key: string]: never; }>;


export type AdminBackupQuery = { __typename?: 'Query', adminBackup: { __typename?: 'AdminBackup', lastOkAt?: string | null, stale: boolean, problem?: string | null, problemLevel?: string | null, lastRun?: { __typename?: 'AdminBackupRun', startedAt: string, finishedAt?: string | null, ok: boolean, error?: string | null, mode: string, localBytes: number, dbBytes: number, offsite?: { __typename?: 'AdminBackupOffsite', target: string, ok: boolean, error?: string | null, lastOkAt?: string | null, freeBytes: number, totalBytes: number, usedBytes: number, snapshots: number, oldest?: string | null, newest?: string | null } | null } | null } };

export type AdminUserRowFragment = { __typename?: 'AdminUser', id: string, username: string, isAdmin: boolean, disabled: boolean, quotaBytes: number, usedBytes: number, aiTokensToday: number, createdAt: string, lastSeenAt?: string | null, fileCount: number, activeSessions: number };

export type AdminSiteSettingsQueryVariables = Exact<{ [key: string]: never; }>;


export type AdminSiteSettingsQuery = { __typename?: 'Query', adminSiteSettings: { __typename?: 'SiteSettings', autoRename: boolean, aiDescribe: boolean } };

export type AdminSetSiteSettingsMutationVariables = Exact<{
  input: SiteSettingsInput;
}>;


export type AdminSetSiteSettingsMutation = { __typename?: 'Mutation', adminSetSiteSettings: { __typename?: 'SiteSettings', autoRename: boolean, aiDescribe: boolean } };

export type AdminUserListQueryVariables = Exact<{
  filter?: InputMaybe<AdminUserFilter>;
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type AdminUserListQuery = { __typename?: 'Query', adminUserList: { __typename?: 'AdminUserPage', total: number, nextCursor?: string | null, items: Array<{ __typename?: 'AdminUser', id: string, username: string, isAdmin: boolean, disabled: boolean, quotaBytes: number, usedBytes: number, aiTokensToday: number, createdAt: string, lastSeenAt?: string | null, fileCount: number, activeSessions: number }> } };

export type AdminUserDetailQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type AdminUserDetailQuery = { __typename?: 'Query', adminUserDetail: { __typename?: 'AdminUserDetail', revokeAdminBlocked?: string | null, user: { __typename?: 'AdminUser', id: string, username: string, isAdmin: boolean, disabled: boolean, quotaBytes: number, usedBytes: number, aiTokensToday: number, createdAt: string, lastSeenAt?: string | null, fileCount: number, activeSessions: number }, usage: { __typename?: 'AccountUsage', quotaBytes: number, usedBytes: number, fileCount: number, folderCount: number, trashCount: number, trashBytes: number, shareCount: number, linkCount: number, aiDays: number, aiRequests: number, aiInputTokens: number, aiOutputTokens: number, aiTokensToday: number, aiCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }>, aiByPurpose: Array<{ __typename?: 'AiPurposeUsage', purpose: string, requests: number, inputTokens: number, outputTokens: number, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> }> }, capabilities: Array<{ __typename?: 'CapabilityState', key: Capability, label: string, siteEnabled: boolean, accountAllowed: boolean, selfEnabled?: boolean | null, effective: boolean, reason: string }>, sessions: Array<{ __typename?: 'Session', familyId: string, userAgent: string, ip: string, createdAt: string, lastSeenAt: string, revokedAt?: string | null, active: boolean, current: boolean }>, recentAudit: Array<{ __typename?: 'AuditEntry', id: string, at: string, actorId?: string | null, actorName: string, via: string, action: AuditAction, targetKind: string, targetId?: string | null, targetName: string, changes: string, summary: string, ip: string }> } };

export type AdminUsageQueryVariables = Exact<{
  days?: InputMaybe<Scalars['Int']['input']>;
}>;


export type AdminUsageQuery = { __typename?: 'Query', adminUsage: { __typename?: 'SiteUsage', userCount: number, disabledCount: number, adminCount: number, quotaBytes: number, usedBytes: number, blobBytes: number, fileCount: number, folderCount: number, aiDays: number, aiRequests: number, aiInputTokens: number, aiOutputTokens: number, aiCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }>, aiByPurpose: Array<{ __typename?: 'AiPurposeUsage', purpose: string, requests: number, inputTokens: number, outputTokens: number, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> }>, topStorage: Array<{ __typename?: 'AdminUser', id: string, username: string, isAdmin: boolean, disabled: boolean, quotaBytes: number, usedBytes: number, aiTokensToday: number, createdAt: string, lastSeenAt?: string | null, fileCount: number, activeSessions: number }>, topAi: Array<{ __typename?: 'UserAiUsage', requests: number, inputTokens: number, outputTokens: number, user: { __typename?: 'AdminUser', id: string, username: string, isAdmin: boolean, disabled: boolean }, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> }> } };

export type AdminAuditLogQueryVariables = Exact<{
  filter?: InputMaybe<AuditFilter>;
  cursor?: InputMaybe<Scalars['String']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type AdminAuditLogQuery = { __typename?: 'Query', adminAuditLog: { __typename?: 'AuditPage', nextCursor?: string | null, items: Array<{ __typename?: 'AuditEntry', id: string, at: string, actorId?: string | null, actorName: string, via: string, action: AuditAction, targetKind: string, targetId?: string | null, targetName: string, changes: string, summary: string, ip: string }> } };

export type AdminSetAdminMutationVariables = Exact<{
  userId: Scalars['ID']['input'];
  admin: Scalars['Boolean']['input'];
}>;


export type AdminSetAdminMutation = { __typename?: 'Mutation', adminSetAdmin: { __typename?: 'AdminUser', id: string, username: string, isAdmin: boolean, disabled: boolean, quotaBytes: number, usedBytes: number, aiTokensToday: number, createdAt: string, lastSeenAt?: string | null, fileCount: number, activeSessions: number } };

export type AdminSetCapabilityMutationVariables = Exact<{
  userId: Scalars['ID']['input'];
  key: Capability;
  allowed: Scalars['Boolean']['input'];
}>;


export type AdminSetCapabilityMutation = { __typename?: 'Mutation', adminSetCapability: { __typename?: 'CapabilityState', key: Capability, label: string, siteEnabled: boolean, accountAllowed: boolean, selfEnabled?: boolean | null, effective: boolean, reason: string } };

export type AdminRevokeSessionMutationVariables = Exact<{
  userId: Scalars['ID']['input'];
  familyId: Scalars['ID']['input'];
}>;


export type AdminRevokeSessionMutation = { __typename?: 'Mutation', adminRevokeSession: boolean };

export type AdminRevokeAllSessionsMutationVariables = Exact<{
  userId: Scalars['ID']['input'];
}>;


export type AdminRevokeAllSessionsMutation = { __typename?: 'Mutation', adminRevokeAllSessions: number };

export type AppPasswordsQueryVariables = Exact<{ [key: string]: never; }>;


export type AppPasswordsQuery = { __typename?: 'Query', appPasswords: Array<{ __typename?: 'AppPassword', id: string, name: string, createdAt: string, lastUsedAt?: string | null }> };

export type CreateAppPasswordMutationVariables = Exact<{
  name: Scalars['String']['input'];
}>;


export type CreateAppPasswordMutation = { __typename?: 'Mutation', createAppPassword: string };

export type RevokeAppPasswordMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RevokeAppPasswordMutation = { __typename?: 'Mutation', revokeAppPassword: boolean };

export type ArchiveInfoQueryVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type ArchiveInfoQuery = { __typename?: 'Query', archiveInfo: { __typename?: 'ArchiveInfo', status: ArchiveStatus, format: string, entryCount: number, fileCount: number, totalSize: number, solid: boolean, encrypted: boolean, error?: string | null } };

export type ArchiveEntriesQueryVariables = Exact<{
  nodeId: Scalars['ID']['input'];
  path?: InputMaybe<Scalars['String']['input']>;
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type ArchiveEntriesQuery = { __typename?: 'Query', archiveEntries: { __typename?: 'ArchiveEntryPage', nextCursor?: string | null, total: number, items: Array<{ __typename?: 'ArchiveEntry', idx: number, path: string, name: string, isDir: boolean, size: number, modifiedAt?: string | null, flag?: string | null, previewable: boolean, downloadable: boolean }> } };

export type ExtractArchiveMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
  base?: InputMaybe<Scalars['String']['input']>;
  paths?: InputMaybe<Array<Scalars['String']['input']> | Scalars['String']['input']>;
  parentId?: InputMaybe<Scalars['ID']['input']>;
}>;


export type ExtractArchiveMutation = { __typename?: 'Mutation', extractArchive: { __typename?: 'Job', id: string, status: JobStatus, title: string } };

export type AiModelFieldsFragment = { __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null };

export type AiProviderFieldsFragment = { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> };

export type AiProviderDetailFieldsFragment = { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, allModels: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> };

export type AiCheckResultFieldsFragment = { __typename?: 'AiCheckResult', ok: boolean, status: number, message: string, latencyMs: number, keyUnverified: boolean, reply: string, models: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> };

export type AiProvidersQueryVariables = Exact<{ [key: string]: never; }>;


export type AiProvidersQuery = { __typename?: 'Query', aiProviders: Array<{ __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> }> };

export type AdminAiProvidersQueryVariables = Exact<{ [key: string]: never; }>;


export type AdminAiProvidersQuery = { __typename?: 'Query', adminAiProviders: Array<{ __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> }> };

export type AiProviderKeyQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type AiProviderKeyQuery = { __typename?: 'Query', aiProviderKey: string };

export type CreateAiProviderMutationVariables = Exact<{
  input: AiProviderInput;
}>;


export type CreateAiProviderMutation = { __typename?: 'Mutation', createAiProvider: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type AdminCreateAiProviderMutationVariables = Exact<{
  input: AiProviderInput;
}>;


export type AdminCreateAiProviderMutation = { __typename?: 'Mutation', adminCreateAiProvider: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type UpdateAiProviderMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  input: AiProviderInput;
}>;


export type UpdateAiProviderMutation = { __typename?: 'Mutation', updateAiProvider: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type DeleteAiProviderMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type DeleteAiProviderMutation = { __typename?: 'Mutation', deleteAiProvider: boolean };

export type SetAiProviderStateMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  on: Scalars['Boolean']['input'];
}>;


export type SetAiProviderStateMutation = { __typename?: 'Mutation', setAiProviderState: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type ReorderAiProvidersMutationVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
}>;


export type ReorderAiProvidersMutation = { __typename?: 'Mutation', reorderAiProviders: boolean };

export type AiProviderQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type AiProviderQuery = { __typename?: 'Query', aiProvider: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, allModels: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type CheckAiProviderMutationVariables = Exact<{
  id?: InputMaybe<Scalars['ID']['input']>;
  draft?: InputMaybe<AiProviderInput>;
}>;


export type CheckAiProviderMutation = { __typename?: 'Mutation', checkAiProvider: { __typename?: 'AiCheckResult', ok: boolean, status: number, message: string, latencyMs: number, keyUnverified: boolean, reply: string, models: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type SyncAiModelsMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type SyncAiModelsMutation = { __typename?: 'Mutation', syncAiModels: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, allModels: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type AddAiModelsMutationVariables = Exact<{
  providerId: Scalars['ID']['input'];
  ids: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type AddAiModelsMutation = { __typename?: 'Mutation', addAiModels: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, allModels: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type UpdateAiModelsMutationVariables = Exact<{
  providerId: Scalars['ID']['input'];
  changes: Array<AiModelChange> | AiModelChange;
}>;


export type UpdateAiModelsMutation = { __typename?: 'Mutation', updateAiModels: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, allModels: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type ReorderAiModelsMutationVariables = Exact<{
  providerId: Scalars['ID']['input'];
  ids: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type ReorderAiModelsMutation = { __typename?: 'Mutation', reorderAiModels: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, allModels: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type MarkAiModelsReviewedMutationVariables = Exact<{
  providerId: Scalars['ID']['input'];
}>;


export type MarkAiModelsReviewedMutation = { __typename?: 'Mutation', markAiModelsReviewed: boolean };

export type TestAiModelMutationVariables = Exact<{
  providerId: Scalars['ID']['input'];
  model: Scalars['String']['input'];
}>;


export type TestAiModelMutation = { __typename?: 'Mutation', testAiModel: { __typename?: 'AiCheckResult', ok: boolean, status: number, message: string, latencyMs: number, keyUnverified: boolean, reply: string, models: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type RefreshAiBalanceMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RefreshAiBalanceMutation = { __typename?: 'Mutation', refreshAiBalance: { __typename?: 'AiProvider', id: string, name: string, kind: AiProviderKind, baseUrl: string, models: Array<string>, hasKey: boolean, site: boolean, dailyTokens: number, usedTokens: number, state: AiProviderState, stateReason: string, stateAt?: string | null, sort: number, modelCount: number, newModels: number, syncedAt?: string | null, updatedAt: string, allModels: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, health?: { __typename?: 'AiHealth', lastOkAt?: string | null, lastErrorAt?: string | null, lastError: string, latencyMs?: number | null } | null, balance?: { __typename?: 'AiBalance', amount?: number | null, used?: number | null, currency: string, unlimited: boolean, at: string, alert?: number | null, low: boolean } | null, modelList: Array<{ __typename?: 'AiModel', id: string, name: string, enabled: boolean, source: AiModelSource, isNew: boolean, missing: boolean, vision?: boolean | null, tools?: boolean | null, reasoning?: Array<string> | null, contextWindow?: number | null, maxOutput?: number | null, thinking?: string | null, metaSource: string, overridden: Array<string>, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }> } };

export type AiUsageReportQueryVariables = Exact<{
  providerId: Scalars['ID']['input'];
  days?: InputMaybe<Scalars['Int']['input']>;
}>;


export type AiUsageReportQuery = { __typename?: 'Query', aiUsageReport: Array<{ __typename?: 'AiUsageRow', day: string, userId: string, userName: string, model: string, purpose: string, requests: number, inputTokens: number, cachedTokens: number, outputTokens: number, cost?: number | null, currency?: string | null, estimated: boolean }> };

export type AiPickerPrefsQueryVariables = Exact<{ [key: string]: never; }>;


export type AiPickerPrefsQuery = { __typename?: 'Query', aiFavorites: Array<string>, aiDefaultModel?: { __typename?: 'AiModelRef', providerId: string, model: string } | null };

export type SetAiDefaultModelMutationVariables = Exact<{
  providerId: Scalars['ID']['input'];
  model: Scalars['String']['input'];
}>;


export type SetAiDefaultModelMutation = { __typename?: 'Mutation', setAiDefaultModel: { __typename?: 'AiModelRef', providerId: string, model: string } };

export type SetAiFavoritesMutationVariables = Exact<{
  keys: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type SetAiFavoritesMutation = { __typename?: 'Mutation', setAiFavorites: Array<string> };

export type AssistantAccessFieldsFragment = { __typename?: 'AssistantAccess', disabled: boolean, groups: Array<{ __typename?: 'AssistantGroup', key: string, label: string, scopes: Array<string>, permission: AssistantPermission, defaultPermission: AssistantPermission, outbound: boolean }> };

export type AssistantAccessQueryVariables = Exact<{ [key: string]: never; }>;


export type AssistantAccessQuery = { __typename?: 'Query', assistantAccess: { __typename?: 'AssistantAccess', disabled: boolean, groups: Array<{ __typename?: 'AssistantGroup', key: string, label: string, scopes: Array<string>, permission: AssistantPermission, defaultPermission: AssistantPermission, outbound: boolean }> } };

export type SetAssistantAccessMutationVariables = Exact<{
  disabled: Scalars['Boolean']['input'];
  groups: Array<AssistantGroupInput> | AssistantGroupInput;
}>;


export type SetAssistantAccessMutation = { __typename?: 'Mutation', setAssistantAccess: { __typename?: 'AssistantAccess', disabled: boolean, groups: Array<{ __typename?: 'AssistantGroup', key: string, label: string, scopes: Array<string>, permission: AssistantPermission, defaultPermission: AssistantPermission, outbound: boolean }> } };

export type AiConversationFieldsFragment = { __typename?: 'AiConversation', id: string, title: string, providerId?: string | null, model: string, entries: number, runner: AiRunner, runStatus?: AiRunStatus | null, inputTokens: number, outputTokens: number, cachedTokens: number, direct: boolean, scheduleId?: string | null, createdAt: string, updatedAt: string, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> };

export type AiConversationsQueryVariables = Exact<{
  before?: InputMaybe<Scalars['Time']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type AiConversationsQuery = { __typename?: 'Query', aiConversations: Array<{ __typename?: 'AiConversation', id: string, title: string, providerId?: string | null, model: string, entries: number, runner: AiRunner, runStatus?: AiRunStatus | null, inputTokens: number, outputTokens: number, cachedTokens: number, direct: boolean, scheduleId?: string | null, createdAt: string, updatedAt: string, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> }> };

export type AiConversationQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type AiConversationQuery = { __typename?: 'Query', aiConversation: { __typename?: 'AiConversation', id: string, title: string, providerId?: string | null, model: string, entries: number, runner: AiRunner, runStatus?: AiRunStatus | null, inputTokens: number, outputTokens: number, cachedTokens: number, direct: boolean, scheduleId?: string | null, createdAt: string, updatedAt: string, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> } };

export type AiEntriesQueryVariables = Exact<{
  conversationId: Scalars['ID']['input'];
  fromSeq?: InputMaybe<Scalars['Int']['input']>;
}>;


export type AiEntriesQuery = { __typename?: 'Query', aiEntries: Array<string> };

export type CreateAiConversationMutationVariables = Exact<{
  title: Scalars['String']['input'];
  providerId?: InputMaybe<Scalars['ID']['input']>;
  model?: InputMaybe<Scalars['String']['input']>;
}>;


export type CreateAiConversationMutation = { __typename?: 'Mutation', createAiConversation: { __typename?: 'AiConversation', id: string, title: string, providerId?: string | null, model: string, entries: number, runner: AiRunner, runStatus?: AiRunStatus | null, inputTokens: number, outputTokens: number, cachedTokens: number, direct: boolean, scheduleId?: string | null, createdAt: string, updatedAt: string, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> } };

export type AppendAiEntriesMutationVariables = Exact<{
  conversationId: Scalars['ID']['input'];
  fromSeq: Scalars['Int']['input'];
  entries: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type AppendAiEntriesMutation = { __typename?: 'Mutation', appendAiEntries: { __typename?: 'AiConversation', id: string, title: string, providerId?: string | null, model: string, entries: number, runner: AiRunner, runStatus?: AiRunStatus | null, inputTokens: number, outputTokens: number, cachedTokens: number, direct: boolean, scheduleId?: string | null, createdAt: string, updatedAt: string, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> } };

export type UpdateAiConversationMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  title?: InputMaybe<Scalars['String']['input']>;
  providerId?: InputMaybe<Scalars['ID']['input']>;
  model?: InputMaybe<Scalars['String']['input']>;
}>;


export type UpdateAiConversationMutation = { __typename?: 'Mutation', updateAiConversation: { __typename?: 'AiConversation', id: string, title: string, providerId?: string | null, model: string, entries: number, runner: AiRunner, runStatus?: AiRunStatus | null, inputTokens: number, outputTokens: number, cachedTokens: number, direct: boolean, scheduleId?: string | null, createdAt: string, updatedAt: string, cost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> } };

export type DeleteAiConversationMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type DeleteAiConversationMutation = { __typename?: 'Mutation', deleteAiConversation: boolean };

export type MarkAiConversationDirectMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type MarkAiConversationDirectMutation = { __typename?: 'Mutation', markAiConversationDirect: boolean };

export type AiRunFieldsFragment = { __typename?: 'AiRun', id: string, conversationId: string, status: AiRunStatus, approval?: string | null, error: string };

export type AiRunAvailableQueryVariables = Exact<{ [key: string]: never; }>;


export type AiRunAvailableQuery = { __typename?: 'Query', aiRunAvailable: boolean };

export type AiRunQueryVariables = Exact<{
  conversationId: Scalars['ID']['input'];
}>;


export type AiRunQuery = { __typename?: 'Query', aiRun?: { __typename?: 'AiRun', id: string, conversationId: string, status: AiRunStatus, approval?: string | null, error: string } | null };

export type StartAiRunMutationVariables = Exact<{
  conversationId?: InputMaybe<Scalars['ID']['input']>;
  text: Scalars['String']['input'];
  context?: InputMaybe<Scalars['String']['input']>;
  providerId: Scalars['ID']['input'];
  model?: InputMaybe<Scalars['String']['input']>;
  images?: InputMaybe<Array<Scalars['String']['input']> | Scalars['String']['input']>;
}>;


export type StartAiRunMutation = { __typename?: 'Mutation', startAiRun: { __typename?: 'AiRun', id: string, conversationId: string, status: AiRunStatus, approval?: string | null, error: string } };

export type AnswerAiRunMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  answer: Scalars['String']['input'];
}>;


export type AnswerAiRunMutation = { __typename?: 'Mutation', answerAiRun: boolean };

export type StopAiRunMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type StopAiRunMutation = { __typename?: 'Mutation', stopAiRun: boolean };

export type SetAiConversationRunnerMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  runner: AiRunner;
}>;


export type SetAiConversationRunnerMutation = { __typename?: 'Mutation', setAiConversationRunner: boolean };

export type NodesByIdsQueryVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
}>;


export type NodesByIdsQuery = { __typename?: 'Query', nodesByIds: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, path?: string | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null, largeUrl?: string | null } }> };

export type NodesByPathsQueryVariables = Exact<{
  paths: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type NodesByPathsQuery = { __typename?: 'Query', nodesByPaths: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, path?: string | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null, largeUrl?: string | null } }> };

export type AiPromptQueryVariables = Exact<{ [key: string]: never; }>;


export type AiPromptQuery = { __typename?: 'Query', aiPrompt: { __typename?: 'AiPrompt', content: string, toolGuideEnabled: boolean, toolGuide: string } };

export type SetAiPromptMutationVariables = Exact<{
  content: Scalars['String']['input'];
  toolGuideEnabled: Scalars['Boolean']['input'];
}>;


export type SetAiPromptMutation = { __typename?: 'Mutation', setAiPrompt: boolean };

export type AiMemoryQueryVariables = Exact<{
  name?: InputMaybe<Scalars['String']['input']>;
}>;


export type AiMemoryQuery = { __typename?: 'Query', aiMemory: string };

export type SetAiMemoryMutationVariables = Exact<{
  name?: InputMaybe<Scalars['String']['input']>;
  content: Scalars['String']['input'];
}>;


export type SetAiMemoryMutation = { __typename?: 'Mutation', setAiMemory: boolean };

export type AiVisionStatsFieldsFragment = { __typename?: 'AiVisionStats', recognized: number, queued: number, today: number, failed: number };

export type AiVisionSettingsFieldsFragment = { __typename?: 'AiVisionSettings', enabled: boolean, providerId?: string | null, model?: string | null, dailyLimit: number, paused: string, estimate?: { __typename?: 'AiMoney', amount: number, currency: string } | null, candidates: Array<{ __typename?: 'AiVisionCandidate', providerId: string, providerName: string, model: string, name: string, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, stats: { __typename?: 'AiVisionStats', recognized: number, queued: number, today: number, failed: number } };

export type AiVisionMineFieldsFragment = { __typename?: 'AiVisionMine', siteEnabled: boolean, enabled: boolean, stats: { __typename?: 'AiVisionStats', recognized: number, queued: number, today: number, failed: number } };

export type AiVisionSettingsQueryVariables = Exact<{ [key: string]: never; }>;


export type AiVisionSettingsQuery = { __typename?: 'Query', aiVisionSettings: { __typename?: 'AiVisionSettings', enabled: boolean, providerId?: string | null, model?: string | null, dailyLimit: number, paused: string, estimate?: { __typename?: 'AiMoney', amount: number, currency: string } | null, candidates: Array<{ __typename?: 'AiVisionCandidate', providerId: string, providerName: string, model: string, name: string, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, stats: { __typename?: 'AiVisionStats', recognized: number, queued: number, today: number, failed: number } } };

export type SetAiVisionSettingsMutationVariables = Exact<{
  input: AiVisionSettingsInput;
}>;


export type SetAiVisionSettingsMutation = { __typename?: 'Mutation', setAiVisionSettings: { __typename?: 'AiVisionSettings', enabled: boolean, providerId?: string | null, model?: string | null, dailyLimit: number, paused: string, estimate?: { __typename?: 'AiMoney', amount: number, currency: string } | null, candidates: Array<{ __typename?: 'AiVisionCandidate', providerId: string, providerName: string, model: string, name: string, price?: { __typename?: 'AiPrice', input?: number | null, output?: number | null, cacheRead?: number | null, currency: string } | null }>, stats: { __typename?: 'AiVisionStats', recognized: number, queued: number, today: number, failed: number } } };

export type AiVisionMineQueryVariables = Exact<{ [key: string]: never; }>;


export type AiVisionMineQuery = { __typename?: 'Query', aiVisionMine: { __typename?: 'AiVisionMine', siteEnabled: boolean, enabled: boolean, stats: { __typename?: 'AiVisionStats', recognized: number, queued: number, today: number, failed: number } } };

export type SetAiVisionMineMutationVariables = Exact<{
  enabled: Scalars['Boolean']['input'];
}>;


export type SetAiVisionMineMutation = { __typename?: 'Mutation', setAiVisionMine: { __typename?: 'AiVisionMine', siteEnabled: boolean, enabled: boolean, stats: { __typename?: 'AiVisionStats', recognized: number, queued: number, today: number, failed: number } } };

export type AiScheduleFieldsFragment = { __typename?: 'AiSchedule', id: string, title: string, prompt: string, providerId?: string | null, model: string, tz: string, enabled: boolean, nextRunAt?: string | null, lastRunAt?: string | null, lastStatus?: string | null, lastError: string, lastConversationId?: string | null, createdAt: string, updatedAt: string, rule: { __typename?: 'AiScheduleRule', kind: AiScheduleKind, time: string, weekdays: Array<number>, day?: number | null }, lastCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> };

export type AiSchedulesQueryVariables = Exact<{ [key: string]: never; }>;


export type AiSchedulesQuery = { __typename?: 'Query', aiSchedules: Array<{ __typename?: 'AiSchedule', id: string, title: string, prompt: string, providerId?: string | null, model: string, tz: string, enabled: boolean, nextRunAt?: string | null, lastRunAt?: string | null, lastStatus?: string | null, lastError: string, lastConversationId?: string | null, createdAt: string, updatedAt: string, rule: { __typename?: 'AiScheduleRule', kind: AiScheduleKind, time: string, weekdays: Array<number>, day?: number | null }, lastCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> }> };

export type CreateAiScheduleMutationVariables = Exact<{
  input: AiScheduleInput;
}>;


export type CreateAiScheduleMutation = { __typename?: 'Mutation', createAiSchedule: { __typename?: 'AiSchedule', id: string, title: string, prompt: string, providerId?: string | null, model: string, tz: string, enabled: boolean, nextRunAt?: string | null, lastRunAt?: string | null, lastStatus?: string | null, lastError: string, lastConversationId?: string | null, createdAt: string, updatedAt: string, rule: { __typename?: 'AiScheduleRule', kind: AiScheduleKind, time: string, weekdays: Array<number>, day?: number | null }, lastCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> } };

export type UpdateAiScheduleMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  input: AiScheduleInput;
}>;


export type UpdateAiScheduleMutation = { __typename?: 'Mutation', updateAiSchedule: { __typename?: 'AiSchedule', id: string, title: string, prompt: string, providerId?: string | null, model: string, tz: string, enabled: boolean, nextRunAt?: string | null, lastRunAt?: string | null, lastStatus?: string | null, lastError: string, lastConversationId?: string | null, createdAt: string, updatedAt: string, rule: { __typename?: 'AiScheduleRule', kind: AiScheduleKind, time: string, weekdays: Array<number>, day?: number | null }, lastCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> } };

export type SetAiScheduleEnabledMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  enabled: Scalars['Boolean']['input'];
}>;


export type SetAiScheduleEnabledMutation = { __typename?: 'Mutation', setAiScheduleEnabled: { __typename?: 'AiSchedule', id: string, title: string, prompt: string, providerId?: string | null, model: string, tz: string, enabled: boolean, nextRunAt?: string | null, lastRunAt?: string | null, lastStatus?: string | null, lastError: string, lastConversationId?: string | null, createdAt: string, updatedAt: string, rule: { __typename?: 'AiScheduleRule', kind: AiScheduleKind, time: string, weekdays: Array<number>, day?: number | null }, lastCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> } };

export type DeleteAiScheduleMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type DeleteAiScheduleMutation = { __typename?: 'Mutation', deleteAiSchedule: boolean };

export type RunAiScheduleNowMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RunAiScheduleNowMutation = { __typename?: 'Mutation', runAiScheduleNow: { __typename?: 'AiSchedule', id: string, title: string, prompt: string, providerId?: string | null, model: string, tz: string, enabled: boolean, nextRunAt?: string | null, lastRunAt?: string | null, lastStatus?: string | null, lastError: string, lastConversationId?: string | null, createdAt: string, updatedAt: string, rule: { __typename?: 'AiScheduleRule', kind: AiScheduleKind, time: string, weekdays: Array<number>, day?: number | null }, lastCost: Array<{ __typename?: 'AiMoney', amount: number, currency: string }> } };

export type RecognizedTextQueryVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type RecognizedTextQuery = { __typename?: 'Query', recognizedText?: string | null };

export type LoginMutationVariables = Exact<{
  username: Scalars['String']['input'];
  password: Scalars['String']['input'];
}>;


export type LoginMutation = { __typename?: 'Mutation', login: { __typename?: 'AuthPayload', accessToken: string, user: { __typename?: 'User', id: string, username: string, quotaBytes: number, usedBytes: number, isAdmin: boolean } } };

export type RegisterMutationVariables = Exact<{
  username: Scalars['String']['input'];
  password: Scalars['String']['input'];
}>;


export type RegisterMutation = { __typename?: 'Mutation', register: { __typename?: 'AuthPayload', accessToken: string, user: { __typename?: 'User', id: string, username: string, quotaBytes: number, usedBytes: number, isAdmin: boolean } } };

export type RefreshMutationVariables = Exact<{ [key: string]: never; }>;


export type RefreshMutation = { __typename?: 'Mutation', refresh: { __typename?: 'AuthPayload', accessToken: string, user: { __typename?: 'User', id: string, username: string, quotaBytes: number, usedBytes: number, isAdmin: boolean } } };

export type LogoutMutationVariables = Exact<{ [key: string]: never; }>;


export type LogoutMutation = { __typename?: 'Mutation', logout: boolean };

export type MeQueryVariables = Exact<{ [key: string]: never; }>;


export type MeQuery = { __typename?: 'Query', me: { __typename?: 'User', id: string, username: string, quotaBytes: number, usedBytes: number, isAdmin: boolean, unreadNotifications: number } };

export type ChangePasswordMutationVariables = Exact<{
  oldPassword: Scalars['String']['input'];
  newPassword: Scalars['String']['input'];
}>;


export type ChangePasswordMutation = { __typename?: 'Mutation', changePassword: { __typename?: 'AuthPayload', accessToken: string, user: { __typename?: 'User', id: string, username: string, quotaBytes: number, usedBytes: number, isAdmin: boolean } } };

export type ChatMessagesQueryVariables = Exact<{
  limit?: InputMaybe<Scalars['Int']['input']>;
  before?: InputMaybe<Scalars['ID']['input']>;
  after?: InputMaybe<Scalars['ID']['input']>;
  query?: InputMaybe<Scalars['String']['input']>;
}>;


export type ChatMessagesQuery = { __typename?: 'Query', chatMessages: Array<{ __typename?: 'ChatMessage', id: string, body: string, createdAt: string, source: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } | null }> };

export type SendChatMessageMutationVariables = Exact<{
  body?: InputMaybe<Scalars['String']['input']>;
  nodeId?: InputMaybe<Scalars['ID']['input']>;
}>;


export type SendChatMessageMutation = { __typename?: 'Mutation', sendChatMessage: { __typename?: 'ChatMessage', id: string, body: string, createdAt: string, source: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } | null } };

export type DeleteChatMessageMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type DeleteChatMessageMutation = { __typename?: 'Mutation', deleteChatMessage: boolean };

export type EnsureChatFolderMutationVariables = Exact<{ [key: string]: never; }>;


export type EnsureChatFolderMutation = { __typename?: 'Mutation', ensureChatFolder: { __typename?: 'Node', id: string, parentId?: string | null, name: string } };

export type ChatFolderInfoQueryVariables = Exact<{ [key: string]: never; }>;


export type ChatFolderInfoQuery = { __typename?: 'Query', chatFolder?: { __typename?: 'Node', id: string, parentId?: string | null, name: string } | null };

export type ClipFieldsFragment = { __typename?: 'Clip', id: string, url: string, title: string, site: string, byline: string, excerpt: string, publishedAt?: string | null, words: number, images: number, readAt?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null, assets?: { __typename?: 'Node', id: string, name: string } | null };

export type ClipsQueryVariables = Exact<{
  unreadOnly?: InputMaybe<Scalars['Boolean']['input']>;
  site?: InputMaybe<Scalars['String']['input']>;
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type ClipsQuery = { __typename?: 'Query', clips: { __typename?: 'ClipPage', nextCursor?: string | null, items: Array<{ __typename?: 'Clip', id: string, url: string, title: string, site: string, byline: string, excerpt: string, publishedAt?: string | null, words: number, images: number, readAt?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null, assets?: { __typename?: 'Node', id: string, name: string } | null }> } };

export type ClipSitesQueryVariables = Exact<{ [key: string]: never; }>;


export type ClipSitesQuery = { __typename?: 'Query', clipSites: Array<{ __typename?: 'ClipSite', site: string, total: number }> };

export type ClipQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type ClipQuery = { __typename?: 'Query', clip: { __typename?: 'Clip', id: string, url: string, title: string, site: string, byline: string, excerpt: string, publishedAt?: string | null, words: number, images: number, readAt?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null, assets?: { __typename?: 'Node', id: string, name: string } | null } };

export type NodeClipQueryVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type NodeClipQuery = { __typename?: 'Query', nodeClip?: { __typename?: 'Clip', id: string, url: string, title: string, site: string, byline: string, excerpt: string, publishedAt?: string | null, words: number, images: number, readAt?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null, assets?: { __typename?: 'Node', id: string, name: string } | null } | null };

export type ClipPrefsQueryVariables = Exact<{ [key: string]: never; }>;


export type ClipPrefsQuery = { __typename?: 'Query', clipPrefs: { __typename?: 'ClipPrefs', folder: string, byMonth: boolean } };

export type ClipUrlMutationVariables = Exact<{
  url: Scalars['String']['input'];
  html?: InputMaybe<Scalars['String']['input']>;
  force?: InputMaybe<Scalars['Boolean']['input']>;
}>;


export type ClipUrlMutation = { __typename?: 'Mutation', clipUrl: { __typename?: 'ClipResult', job?: { __typename?: 'Job', id: string, kind: JobKind, status: JobStatus, title: string, url?: string | null, parentId?: string | null, bytesDone: number, bytesTotal?: number | null, filesDone: number, filesTotal?: number | null, filesSkipped: number, errorCode?: string | null, errorMessage?: string | null, attempts: number, source: string, createdAt: string, startedAt?: string | null, finishedAt?: string | null, result?: { __typename?: 'Node', id: string, name: string, kind: NodeKind, parentId?: string | null } | null } | null, existing?: { __typename?: 'Clip', id: string, url: string, title: string, site: string, byline: string, excerpt: string, publishedAt?: string | null, words: number, images: number, readAt?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null, assets?: { __typename?: 'Node', id: string, name: string } | null } | null } };

export type MarkClipReadMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  read?: InputMaybe<Scalars['Boolean']['input']>;
}>;


export type MarkClipReadMutation = { __typename?: 'Mutation', markClipRead: { __typename?: 'Clip', id: string, url: string, title: string, site: string, byline: string, excerpt: string, publishedAt?: string | null, words: number, images: number, readAt?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null, assets?: { __typename?: 'Node', id: string, name: string } | null } };

export type SetClipPrefsMutationVariables = Exact<{
  input: ClipPrefsInput;
}>;


export type SetClipPrefsMutation = { __typename?: 'Mutation', setClipPrefs: { __typename?: 'ClipPrefs', folder: string, byMonth: boolean } };

export type FileRequestFieldsFragment = { __typename?: 'FileRequest', id: string, token: string, title: string, note: string, hasPassword: boolean, requireName: boolean, groupByUploader: boolean, maxFileSize?: number | null, maxTotalBytes?: number | null, maxFiles?: number | null, expiresAt?: string | null, createdAt: string, fileCount: number, totalBytes: number, uploaderCount: number, newCount: number, lastUploadAt?: string | null, folder: { __typename?: 'Node', id: string, name: string, parentId?: string | null } };

export type MyFileRequestsQueryVariables = Exact<{ [key: string]: never; }>;


export type MyFileRequestsQuery = { __typename?: 'Query', myFileRequests: Array<{ __typename?: 'FileRequest', id: string, token: string, title: string, note: string, hasPassword: boolean, requireName: boolean, groupByUploader: boolean, maxFileSize?: number | null, maxTotalBytes?: number | null, maxFiles?: number | null, expiresAt?: string | null, createdAt: string, fileCount: number, totalBytes: number, uploaderCount: number, newCount: number, lastUploadAt?: string | null, folder: { __typename?: 'Node', id: string, name: string, parentId?: string | null } }> };

export type CreateFileRequestMutationVariables = Exact<{
  folderId: Scalars['ID']['input'];
  input: FileRequestInput;
  password?: InputMaybe<Scalars['String']['input']>;
}>;


export type CreateFileRequestMutation = { __typename?: 'Mutation', createFileRequest: { __typename?: 'FileRequest', id: string, token: string, title: string, note: string, hasPassword: boolean, requireName: boolean, groupByUploader: boolean, maxFileSize?: number | null, maxTotalBytes?: number | null, maxFiles?: number | null, expiresAt?: string | null, createdAt: string, fileCount: number, totalBytes: number, uploaderCount: number, newCount: number, lastUploadAt?: string | null, folder: { __typename?: 'Node', id: string, name: string, parentId?: string | null } } };

export type UpdateFileRequestMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  input: FileRequestInput;
}>;


export type UpdateFileRequestMutation = { __typename?: 'Mutation', updateFileRequest: { __typename?: 'FileRequest', id: string, token: string, title: string, note: string, hasPassword: boolean, requireName: boolean, groupByUploader: boolean, maxFileSize?: number | null, maxTotalBytes?: number | null, maxFiles?: number | null, expiresAt?: string | null, createdAt: string, fileCount: number, totalBytes: number, uploaderCount: number, newCount: number, lastUploadAt?: string | null, folder: { __typename?: 'Node', id: string, name: string, parentId?: string | null } } };

export type RevokeFileRequestMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RevokeFileRequestMutation = { __typename?: 'Mutation', revokeFileRequest: boolean };

export type MarkFileRequestSeenMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type MarkFileRequestSeenMutation = { __typename?: 'Mutation', markFileRequestSeen: boolean };

export type FileRequestUploadsQueryVariables = Exact<{
  id: Scalars['ID']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type FileRequestUploadsQuery = { __typename?: 'Query', fileRequestUploads: { __typename?: 'FileRequestUploadPage', nextCursor?: string | null, items: Array<{ __typename?: 'FileRequestUpload', id: string, fileName: string, size: number, uploaderName: string, ip?: string | null, userAgent?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string } | null }> } };

export type FileRequestInfoQueryVariables = Exact<{
  token: Scalars['String']['input'];
}>;


export type FileRequestInfoQuery = { __typename?: 'Query', fileRequestInfo: { __typename?: 'FileRequestInfo', title: string, note: string, needPassword: boolean, needName: boolean, maxFileSize?: number | null, expiresAt?: string | null, closed: boolean } };

export type OpenFileRequestMutationVariables = Exact<{
  token: Scalars['String']['input'];
  password?: InputMaybe<Scalars['String']['input']>;
  uploaderName?: InputMaybe<Scalars['String']['input']>;
}>;


export type OpenFileRequestMutation = { __typename?: 'Mutation', openFileRequest: { __typename?: 'CollectAuth', accessToken: string } };

export type CollectSessionFieldsFragment = { __typename?: 'UploadSession', id: string, partSize: number, uploadedParts: Array<number>, expiresAt: string, status: string, partUrls: Array<{ __typename?: 'PartUrl', partNumber: number, url: string }> };

export type CollectInitUploadMutationVariables = Exact<{
  name: Scalars['String']['input'];
  size: Scalars['Int64']['input'];
}>;


export type CollectInitUploadMutation = { __typename?: 'Mutation', collectInitUpload: { __typename?: 'UploadSession', id: string, partSize: number, uploadedParts: Array<number>, expiresAt: string, status: string, partUrls: Array<{ __typename?: 'PartUrl', partNumber: number, url: string }> } };

export type CollectUploadSessionQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type CollectUploadSessionQuery = { __typename?: 'Query', collectUploadSession: { __typename?: 'UploadSession', id: string, partSize: number, uploadedParts: Array<number>, expiresAt: string, status: string, partUrls: Array<{ __typename?: 'PartUrl', partNumber: number, url: string }> } };

export type CollectCompleteUploadMutationVariables = Exact<{
  sessionId: Scalars['ID']['input'];
  etags: Array<PartEtag> | PartEtag;
}>;


export type CollectCompleteUploadMutation = { __typename?: 'Mutation', collectCompleteUpload: { __typename?: 'CollectUpload', name: string, size: number, createdAt: string } };

export type CollectAbortUploadMutationVariables = Exact<{
  sessionId: Scalars['ID']['input'];
}>;


export type CollectAbortUploadMutation = { __typename?: 'Mutation', collectAbortUpload: boolean };

export type CollectMyUploadsQueryVariables = Exact<{ [key: string]: never; }>;


export type CollectMyUploadsQuery = { __typename?: 'Query', collectMyUploads: Array<{ __typename?: 'CollectUpload', name: string, size: number, createdAt: string }> };

export type NodeDescriptionFieldsFragment = { __typename?: 'NodeDescription', text: string, source: NodeDescriptionSource, aiModel?: string | null, updatedAt: string };

export type NodeDescriptionQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type NodeDescriptionQuery = { __typename?: 'Query', node: { __typename?: 'Node', id: string, description?: { __typename?: 'NodeDescription', text: string, source: NodeDescriptionSource, aiModel?: string | null, updatedAt: string } | null } };

export type SetNodeDescriptionMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
  text: Scalars['String']['input'];
  aiModel?: InputMaybe<Scalars['String']['input']>;
  expectedUpdatedAt?: InputMaybe<Scalars['Time']['input']>;
}>;


export type SetNodeDescriptionMutation = { __typename?: 'Mutation', setNodeDescription: { __typename?: 'Node', id: string, description?: { __typename?: 'NodeDescription', text: string, source: NodeDescriptionSource, aiModel?: string | null, updatedAt: string } | null } };

export type ClearNodeDescriptionMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type ClearNodeDescriptionMutation = { __typename?: 'Mutation', clearNodeDescription: { __typename?: 'Node', id: string, description?: { __typename?: 'NodeDescription', text: string, source: NodeDescriptionSource, aiModel?: string | null, updatedAt: string } | null } };

export type GenerateNodeDescriptionMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
  providerId: Scalars['ID']['input'];
  model: Scalars['String']['input'];
}>;


export type GenerateNodeDescriptionMutation = { __typename?: 'Mutation', generateNodeDescription: { __typename?: 'NodeDescriptionDraft', text: string, providerId: string, model: string, basis: string, inputTokens: number, outputTokens: number, cost?: { __typename?: 'AiMoney', amount: number, currency: string } | null } };

export type DeskNoteFilesQueryVariables = Exact<{
  parentId?: InputMaybe<Scalars['ID']['input']>;
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type DeskNoteFilesQuery = { __typename?: 'Query', children: { __typename?: 'NodePage', nextCursor?: string | null, items: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, sha256?: string | null, updatedAt: string, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } }> } };

export type DeskNoteFolderQueryVariables = Exact<{
  path: Scalars['String']['input'];
}>;


export type DeskNoteFolderQuery = { __typename?: 'Query', nodesByPaths: Array<{ __typename?: 'Node', id: string, kind: NodeKind, path?: string | null }> };

export type DeskNoteNodePathQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type DeskNoteNodePathQuery = { __typename?: 'Query', node: { __typename?: 'Node', id: string, parentId?: string | null, path?: string | null } };

export type FeedFieldsFragment = { __typename?: 'Feed', id: string, kind: FeedKind, url: string, title: string, siteUrl: string, folderPath?: string | null, mode: FeedMode, includeWords: string, excludeWords: string, assetPattern: string, prerelease: boolean, keepLast: number, intervalMinutes: number, enabled: boolean, lastCheckedAt?: string | null, lastOkAt?: string | null, lastError?: string | null, failCount: number, nextCheckAt: string, createdAt: string, itemCount: number, newCount: number, latestAt?: string | null, folder?: { __typename?: 'Node', id: string, parentId?: string | null, name: string } | null };

export type FeedItemFieldsFragment = { __typename?: 'FeedItem', id: string, title: string, url: string, enclosureUrl: string, enclosureType: string, enclosureSize?: number | null, publishedAt?: string | null, state: FeedItemState, error?: string | null, jobId?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null };

export type FeedsQueryVariables = Exact<{ [key: string]: never; }>;


export type FeedsQuery = { __typename?: 'Query', feeds: Array<{ __typename?: 'Feed', id: string, kind: FeedKind, url: string, title: string, siteUrl: string, folderPath?: string | null, mode: FeedMode, includeWords: string, excludeWords: string, assetPattern: string, prerelease: boolean, keepLast: number, intervalMinutes: number, enabled: boolean, lastCheckedAt?: string | null, lastOkAt?: string | null, lastError?: string | null, failCount: number, nextCheckAt: string, createdAt: string, itemCount: number, newCount: number, latestAt?: string | null, folder?: { __typename?: 'Node', id: string, parentId?: string | null, name: string } | null }> };

export type FeedQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type FeedQuery = { __typename?: 'Query', feed: { __typename?: 'Feed', id: string, kind: FeedKind, url: string, title: string, siteUrl: string, folderPath?: string | null, mode: FeedMode, includeWords: string, excludeWords: string, assetPattern: string, prerelease: boolean, keepLast: number, intervalMinutes: number, enabled: boolean, lastCheckedAt?: string | null, lastOkAt?: string | null, lastError?: string | null, failCount: number, nextCheckAt: string, createdAt: string, itemCount: number, newCount: number, latestAt?: string | null, folder?: { __typename?: 'Node', id: string, parentId?: string | null, name: string } | null } };

export type FeedItemsQueryVariables = Exact<{
  feedId: Scalars['ID']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type FeedItemsQuery = { __typename?: 'Query', feedItems: { __typename?: 'FeedItemPage', nextCursor?: string | null, items: Array<{ __typename?: 'FeedItem', id: string, title: string, url: string, enclosureUrl: string, enclosureType: string, enclosureSize?: number | null, publishedAt?: string | null, state: FeedItemState, error?: string | null, jobId?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null }> } };

export type PreviewFeedQueryVariables = Exact<{
  url: Scalars['String']['input'];
  assetPattern?: InputMaybe<Scalars['String']['input']>;
  prerelease?: InputMaybe<Scalars['Boolean']['input']>;
}>;


export type PreviewFeedQuery = { __typename?: 'Query', previewFeed: { __typename?: 'FeedPreview', kind: FeedKind, url: string, title: string, siteUrl: string, podcast: boolean, suggestedMode: FeedMode, items: Array<{ __typename?: 'FeedPreviewItem', title: string, url: string, enclosureUrl: string, enclosureSize?: number | null, publishedAt?: string | null }> } };

export type ExportOpmlQueryVariables = Exact<{ [key: string]: never; }>;


export type ExportOpmlQuery = { __typename?: 'Query', exportOpml: string };

export type CreateFeedMutationVariables = Exact<{
  input: FeedInput;
}>;


export type CreateFeedMutation = { __typename?: 'Mutation', createFeed: { __typename?: 'Feed', id: string, kind: FeedKind, url: string, title: string, siteUrl: string, folderPath?: string | null, mode: FeedMode, includeWords: string, excludeWords: string, assetPattern: string, prerelease: boolean, keepLast: number, intervalMinutes: number, enabled: boolean, lastCheckedAt?: string | null, lastOkAt?: string | null, lastError?: string | null, failCount: number, nextCheckAt: string, createdAt: string, itemCount: number, newCount: number, latestAt?: string | null, folder?: { __typename?: 'Node', id: string, parentId?: string | null, name: string } | null } };

export type UpdateFeedMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  input: FeedInput;
}>;


export type UpdateFeedMutation = { __typename?: 'Mutation', updateFeed: { __typename?: 'Feed', id: string, kind: FeedKind, url: string, title: string, siteUrl: string, folderPath?: string | null, mode: FeedMode, includeWords: string, excludeWords: string, assetPattern: string, prerelease: boolean, keepLast: number, intervalMinutes: number, enabled: boolean, lastCheckedAt?: string | null, lastOkAt?: string | null, lastError?: string | null, failCount: number, nextCheckAt: string, createdAt: string, itemCount: number, newCount: number, latestAt?: string | null, folder?: { __typename?: 'Node', id: string, parentId?: string | null, name: string } | null } };

export type DeleteFeedMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type DeleteFeedMutation = { __typename?: 'Mutation', deleteFeed: boolean };

export type RefreshFeedMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RefreshFeedMutation = { __typename?: 'Mutation', refreshFeed: { __typename?: 'Feed', id: string, kind: FeedKind, url: string, title: string, siteUrl: string, folderPath?: string | null, mode: FeedMode, includeWords: string, excludeWords: string, assetPattern: string, prerelease: boolean, keepLast: number, intervalMinutes: number, enabled: boolean, lastCheckedAt?: string | null, lastOkAt?: string | null, lastError?: string | null, failCount: number, nextCheckAt: string, createdAt: string, itemCount: number, newCount: number, latestAt?: string | null, folder?: { __typename?: 'Node', id: string, parentId?: string | null, name: string } | null } };

export type FetchFeedItemMutationVariables = Exact<{
  itemId: Scalars['ID']['input'];
  mode: FeedMode;
}>;


export type FetchFeedItemMutation = { __typename?: 'Mutation', fetchFeedItem: { __typename?: 'FeedItem', id: string, title: string, url: string, enclosureUrl: string, enclosureType: string, enclosureSize?: number | null, publishedAt?: string | null, state: FeedItemState, error?: string | null, jobId?: string | null, createdAt: string, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind } | null } };

export type ImportOpmlMutationVariables = Exact<{
  opml: Scalars['String']['input'];
}>;


export type ImportOpmlMutation = { __typename?: 'Mutation', importOpml: { __typename?: 'OpmlImportResult', added: number, existed: number, failed: Array<{ __typename?: 'OpmlFailure', url: string, reason: string }> } };

export type JobFieldsFragment = { __typename?: 'Job', id: string, kind: JobKind, status: JobStatus, title: string, url?: string | null, parentId?: string | null, bytesDone: number, bytesTotal?: number | null, filesDone: number, filesTotal?: number | null, filesSkipped: number, errorCode?: string | null, errorMessage?: string | null, attempts: number, source: string, createdAt: string, startedAt?: string | null, finishedAt?: string | null, result?: { __typename?: 'Node', id: string, name: string, kind: NodeKind, parentId?: string | null } | null };

export type MyJobsQueryVariables = Exact<{
  active?: InputMaybe<Scalars['Boolean']['input']>;
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type MyJobsQuery = { __typename?: 'Query', myJobs: { __typename?: 'JobPage', nextCursor?: string | null, items: Array<{ __typename?: 'Job', id: string, kind: JobKind, status: JobStatus, title: string, url?: string | null, parentId?: string | null, bytesDone: number, bytesTotal?: number | null, filesDone: number, filesTotal?: number | null, filesSkipped: number, errorCode?: string | null, errorMessage?: string | null, attempts: number, source: string, createdAt: string, startedAt?: string | null, finishedAt?: string | null, result?: { __typename?: 'Node', id: string, name: string, kind: NodeKind, parentId?: string | null } | null }> } };

export type JobQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type JobQuery = { __typename?: 'Query', job: { __typename?: 'Job', id: string, kind: JobKind, status: JobStatus, title: string, url?: string | null, parentId?: string | null, bytesDone: number, bytesTotal?: number | null, filesDone: number, filesTotal?: number | null, filesSkipped: number, errorCode?: string | null, errorMessage?: string | null, attempts: number, source: string, createdAt: string, startedAt?: string | null, finishedAt?: string | null, result?: { __typename?: 'Node', id: string, name: string, kind: NodeKind, parentId?: string | null } | null } };

export type FetchEnabledQueryVariables = Exact<{ [key: string]: never; }>;


export type FetchEnabledQuery = { __typename?: 'Query', fetchEnabled: boolean };

export type FetchUrlsMutationVariables = Exact<{
  urls: Array<Scalars['String']['input']> | Scalars['String']['input'];
  parentId?: InputMaybe<Scalars['ID']['input']>;
}>;


export type FetchUrlsMutation = { __typename?: 'Mutation', fetchUrls: Array<{ __typename?: 'Job', id: string, kind: JobKind, status: JobStatus, title: string, url?: string | null, parentId?: string | null, bytesDone: number, bytesTotal?: number | null, filesDone: number, filesTotal?: number | null, filesSkipped: number, errorCode?: string | null, errorMessage?: string | null, attempts: number, source: string, createdAt: string, startedAt?: string | null, finishedAt?: string | null, result?: { __typename?: 'Node', id: string, name: string, kind: NodeKind, parentId?: string | null } | null }> };

export type CancelJobMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type CancelJobMutation = { __typename?: 'Mutation', cancelJob: { __typename?: 'Job', id: string, kind: JobKind, status: JobStatus, title: string, url?: string | null, parentId?: string | null, bytesDone: number, bytesTotal?: number | null, filesDone: number, filesTotal?: number | null, filesSkipped: number, errorCode?: string | null, errorMessage?: string | null, attempts: number, source: string, createdAt: string, startedAt?: string | null, finishedAt?: string | null, result?: { __typename?: 'Node', id: string, name: string, kind: NodeKind, parentId?: string | null } | null } };

export type RetryJobMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RetryJobMutation = { __typename?: 'Mutation', retryJob: { __typename?: 'Job', id: string, kind: JobKind, status: JobStatus, title: string, url?: string | null, parentId?: string | null, bytesDone: number, bytesTotal?: number | null, filesDone: number, filesTotal?: number | null, filesSkipped: number, errorCode?: string | null, errorMessage?: string | null, attempts: number, source: string, createdAt: string, startedAt?: string | null, finishedAt?: string | null, result?: { __typename?: 'Node', id: string, name: string, kind: NodeKind, parentId?: string | null } | null } };

export type ClearFinishedJobsMutationVariables = Exact<{ [key: string]: never; }>;


export type ClearFinishedJobsMutation = { __typename?: 'Mutation', clearFinishedJobs: number };

export type LinkUsageFieldsFragment = { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number };

export type DirectLinkFieldsFragment = { __typename?: 'DirectLink', id: string, token: string, path: string, url: string, nodeId: string, name: string, mime?: string | null, size?: number | null, status: LinkStatus, pauseReason?: string | null, source: string, createdAt: string, expiresAt?: string | null, refererHosts?: Array<string> | null, allowNoReferer?: boolean | null, dailyBytesCap?: number | null, autoPause: boolean, hasGps: boolean, hitsTotal: number, bytesTotal: number, lastHitAt?: string | null, today: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number }, last30Days: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number } };

export type LinksEnabledQueryVariables = Exact<{ [key: string]: never; }>;


export type LinksEnabledQuery = { __typename?: 'Query', linksEnabled: boolean };

export type MyLinksQueryVariables = Exact<{
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type MyLinksQuery = { __typename?: 'Query', myLinks: { __typename?: 'DirectLinkPage', nextCursor?: string | null, total: number, items: Array<{ __typename?: 'DirectLink', id: string, token: string, path: string, url: string, nodeId: string, name: string, mime?: string | null, size?: number | null, status: LinkStatus, pauseReason?: string | null, source: string, createdAt: string, expiresAt?: string | null, refererHosts?: Array<string> | null, allowNoReferer?: boolean | null, dailyBytesCap?: number | null, autoPause: boolean, hasGps: boolean, hitsTotal: number, bytesTotal: number, lastHitAt?: string | null, today: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number }, last30Days: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number } }> } };

export type LinkQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type LinkQuery = { __typename?: 'Query', link: { __typename?: 'DirectLink', id: string, token: string, path: string, url: string, nodeId: string, name: string, mime?: string | null, size?: number | null, status: LinkStatus, pauseReason?: string | null, source: string, createdAt: string, expiresAt?: string | null, refererHosts?: Array<string> | null, allowNoReferer?: boolean | null, dailyBytesCap?: number | null, autoPause: boolean, hasGps: boolean, hitsTotal: number, bytesTotal: number, lastHitAt?: string | null, today: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number }, last30Days: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number } } };

export type LinkStatsQueryVariables = Exact<{
  id: Scalars['ID']['input'];
  hours?: InputMaybe<Scalars['Int']['input']>;
}>;


export type LinkStatsQuery = { __typename?: 'Query', linkStats: Array<{ __typename?: 'LinkHourStat', hour: string, hits: number, bytes: number, blocked: number, ips: number }> };

export type LinkReferersQueryVariables = Exact<{
  id: Scalars['ID']['input'];
  days?: InputMaybe<Scalars['Int']['input']>;
}>;


export type LinkReferersQuery = { __typename?: 'Query', linkReferers: Array<{ __typename?: 'LinkReferer', host: string, hits: number, bytes: number }> };

export type LinkHitsQueryVariables = Exact<{
  id: Scalars['ID']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type LinkHitsQuery = { __typename?: 'Query', linkHits: { __typename?: 'LinkHitPage', nextCursor?: string | null, items: Array<{ __typename?: 'LinkHit', at: string, ip: string, userAgent: string, referer: string, status: number, bytes: number }> } };

export type LinkPrefsFieldsFragment = { __typename?: 'LinkPrefs', refererHosts: Array<string>, allowNoReferer: boolean, imageFolder: string, stripGps: boolean, dailyBytesCapDefault: number, monthlyBytesCap: number, monthlyBytesUsed: number };

export type LinkPrefsQueryVariables = Exact<{ [key: string]: never; }>;


export type LinkPrefsQuery = { __typename?: 'Query', linkPrefs: { __typename?: 'LinkPrefs', refererHosts: Array<string>, allowNoReferer: boolean, imageFolder: string, stripGps: boolean, dailyBytesCapDefault: number, monthlyBytesCap: number, monthlyBytesUsed: number } };

export type CreateLinksMutationVariables = Exact<{
  nodeIds: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
}>;


export type CreateLinksMutation = { __typename?: 'Mutation', createLinks: Array<{ __typename?: 'DirectLink', id: string, token: string, path: string, url: string, nodeId: string, name: string, mime?: string | null, size?: number | null, status: LinkStatus, pauseReason?: string | null, source: string, createdAt: string, expiresAt?: string | null, refererHosts?: Array<string> | null, allowNoReferer?: boolean | null, dailyBytesCap?: number | null, autoPause: boolean, hasGps: boolean, hitsTotal: number, bytesTotal: number, lastHitAt?: string | null, today: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number }, last30Days: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number } }> };

export type UpdateLinkMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  input: DirectLinkInput;
}>;


export type UpdateLinkMutation = { __typename?: 'Mutation', updateLink: { __typename?: 'DirectLink', id: string, token: string, path: string, url: string, nodeId: string, name: string, mime?: string | null, size?: number | null, status: LinkStatus, pauseReason?: string | null, source: string, createdAt: string, expiresAt?: string | null, refererHosts?: Array<string> | null, allowNoReferer?: boolean | null, dailyBytesCap?: number | null, autoPause: boolean, hasGps: boolean, hitsTotal: number, bytesTotal: number, lastHitAt?: string | null, today: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number }, last30Days: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number } } };

export type PauseLinkMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  paused: Scalars['Boolean']['input'];
}>;


export type PauseLinkMutation = { __typename?: 'Mutation', pauseLink: { __typename?: 'DirectLink', id: string, token: string, path: string, url: string, nodeId: string, name: string, mime?: string | null, size?: number | null, status: LinkStatus, pauseReason?: string | null, source: string, createdAt: string, expiresAt?: string | null, refererHosts?: Array<string> | null, allowNoReferer?: boolean | null, dailyBytesCap?: number | null, autoPause: boolean, hasGps: boolean, hitsTotal: number, bytesTotal: number, lastHitAt?: string | null, today: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number }, last30Days: { __typename?: 'LinkUsage', hits: number, bytes: number, blocked: number } } };

export type RevokeLinkMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RevokeLinkMutation = { __typename?: 'Mutation', revokeLink: boolean };

export type SetLinkPrefsMutationVariables = Exact<{
  input: LinkPrefsInput;
}>;


export type SetLinkPrefsMutation = { __typename?: 'Mutation', setLinkPrefs: { __typename?: 'LinkPrefs', refererHosts: Array<string>, allowNoReferer: boolean, imageFolder: string, stripGps: boolean, dailyBytesCapDefault: number, monthlyBytesCap: number, monthlyBytesUsed: number } };

export type AdminLinkStatsQueryVariables = Exact<{ [key: string]: never; }>;


export type AdminLinkStatsQuery = { __typename?: 'Query', adminLinkStats: { __typename?: 'AdminLinkStats', monthHits: number, monthBytes: number, monthlyBytesCap: number, top: Array<{ __typename?: 'AdminLink', id: string, owner: string, name: string, path: string, status: LinkStatus, monthHits: number, monthBytes: number }> } };

export type AdminPauseLinkMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  paused: Scalars['Boolean']['input'];
}>;


export type AdminPauseLinkMutation = { __typename?: 'Mutation', adminPauseLink: boolean };

export type AdminRevokeLinkMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type AdminRevokeLinkMutation = { __typename?: 'Mutation', adminRevokeLink: boolean };

export type NodeThumbQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type NodeThumbQuery = { __typename?: 'Query', node: { __typename?: 'Node', id: string, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } };

export type McpapiKeysQueryVariables = Exact<{ [key: string]: never; }>;


export type McpapiKeysQuery = { __typename?: 'Query', mcpAPIKeys: Array<{ __typename?: 'MCPAPIKey', id: string, name: string, scopes: Array<string>, createdAt: string, lastUsedAt?: string | null }> };

export type CreateMcpapiKeyMutationVariables = Exact<{
  name: Scalars['String']['input'];
  scopes: Array<Scalars['String']['input']> | Scalars['String']['input'];
}>;


export type CreateMcpapiKeyMutation = { __typename?: 'Mutation', createMCPAPIKey: { __typename?: 'MCPAPIKeyCreated', token: string, credential: { __typename?: 'MCPAPIKey', id: string, name: string, scopes: Array<string>, createdAt: string, lastUsedAt?: string | null } } };

export type RevokeMcpapiKeyMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RevokeMcpapiKeyMutation = { __typename?: 'Mutation', revokeMCPAPIKey: boolean };

export type OAuthGrantsQueryVariables = Exact<{ [key: string]: never; }>;


export type OAuthGrantsQuery = { __typename?: 'Query', oauthGrants: Array<{ __typename?: 'OAuthGrant', id: string, clientId: string, clientName: string, scopes: Array<string>, createdAt: string, updatedAt: string }> };

export type RevokeOAuthGrantMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RevokeOAuthGrantMutation = { __typename?: 'Mutation', revokeOAuthGrant: boolean };

export type OAuthAuthorizationRequestQueryVariables = Exact<{
  input: OAuthAuthorizationInput;
}>;


export type OAuthAuthorizationRequestQuery = { __typename?: 'Query', oauthAuthorizationRequest: { __typename?: 'OAuthAuthorizationRequest', clientName: string, scopes: Array<string> } };

export type DecideOAuthAuthorizationMutationVariables = Exact<{
  input: OAuthAuthorizationInput;
  approved: Scalars['Boolean']['input'];
}>;


export type DecideOAuthAuthorizationMutation = { __typename?: 'Mutation', decideOAuthAuthorization: { __typename?: 'OAuthAuthorizationResult', redirectUrl: string } };

export type McpAccessRootsQueryVariables = Exact<{ [key: string]: never; }>;


export type McpAccessRootsQuery = { __typename?: 'Query', mcpAccessRoots: Array<{ __typename?: 'MCPAccessRoot', credentialId: string, credentialType: string, rootId: string, rootName: string }> };

export type SetMcpAccessRootMutationVariables = Exact<{
  credentialId: Scalars['ID']['input'];
  credentialType: Scalars['String']['input'];
  rootPath?: InputMaybe<Scalars['String']['input']>;
}>;


export type SetMcpAccessRootMutation = { __typename?: 'Mutation', setMCPAccessRoot: boolean };

export type McpAuditQueryVariables = Exact<{
  beforeId?: InputMaybe<Scalars['Int64']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type McpAuditQuery = { __typename?: 'Query', mcpAudit: Array<{ __typename?: 'MCPAuditEvent', id: number, credentialId: string, credentialType: string, endpoint: string, tool: string, status: string, errorCode?: string | null, createdAt: string }> };

export type PlayProgressFieldsFragment = { __typename?: 'PlayProgress', position: number, duration: number, finished: boolean, updatedAt: string };

export type PlaylistQueryVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type PlaylistQuery = { __typename?: 'Query', playlist: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind } }> };

export type RecentPlaysQueryVariables = Exact<{
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type RecentPlaysQuery = { __typename?: 'Query', recentPlays: Array<{ __typename?: 'RecentPlay', node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } }, progress: { __typename?: 'PlayProgress', position: number, duration: number, finished: boolean, updatedAt: string } }> };

export type SaveProgressMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
  position: Scalars['Float']['input'];
  duration: Scalars['Float']['input'];
}>;


export type SaveProgressMutation = { __typename?: 'Mutation', saveProgress?: { __typename?: 'PlayProgress', position: number, duration: number, finished: boolean, updatedAt: string } | null };

export type ClearProgressMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type ClearProgressMutation = { __typename?: 'Mutation', clearProgress: boolean };

export type ChildrenQueryVariables = Exact<{
  parentId?: InputMaybe<Scalars['ID']['input']>;
  cursor?: InputMaybe<Scalars['String']['input']>;
  order?: InputMaybe<NodeOrder>;
  desc?: InputMaybe<Scalars['Boolean']['input']>;
}>;


export type ChildrenQuery = { __typename?: 'Query', children: { __typename?: 'NodePage', nextCursor?: string | null, total: number, items: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, subtreeBytes?: number | null, subtreeCount?: number | null, statsStale?: boolean | null, updatedAt: string, starred: boolean, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } }> } };

export type NodePreviewQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type NodePreviewQuery = { __typename?: 'Query', node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null, largeUrl?: string | null, contentUrl?: string | null, status?: TaskStatus | null, durationSec?: number | null, markdown: boolean, subtitles: Array<{ __typename?: 'SubtitleTrack', nodeId: string, name: string, label: string, lang: string, default: boolean }>, remux?: { __typename?: 'RemuxInfo', status: RemuxStatus, progress?: number | null, url?: string | null, direct: boolean, message?: string | null, subtitles: Array<{ __typename?: 'EmbeddedSubtitle', label: string, lang: string, url: string, default: boolean }> } | null }, playProgress?: { __typename?: 'PlayProgress', position: number, duration: number, finished: boolean, updatedAt: string } | null } };

export type RemuxFieldsFragment = { __typename?: 'RemuxInfo', status: RemuxStatus, progress?: number | null, url?: string | null, direct: boolean, message?: string | null, subtitles: Array<{ __typename?: 'EmbeddedSubtitle', label: string, lang: string, url: string, default: boolean }> };

export type RequestRemuxMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type RequestRemuxMutation = { __typename?: 'Mutation', requestRemux: { __typename?: 'RemuxInfo', status: RemuxStatus, progress?: number | null, url?: string | null, direct: boolean, message?: string | null, subtitles: Array<{ __typename?: 'EmbeddedSubtitle', label: string, lang: string, url: string, default: boolean }> } };

export type RequestPreviewMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type RequestPreviewMutation = { __typename?: 'Mutation', requestPreview: { __typename?: 'PreviewInfo', kind: PreviewKind, status?: TaskStatus | null, contentUrl?: string | null } };

export type NodeQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type NodeQuery = { __typename?: 'Query', node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, updatedAt: string } };

export type NodeDetailQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type NodeDetailQuery = { __typename?: 'Query', node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, sha256?: string | null, createdAt: string, updatedAt: string, starred: boolean, subtreeBytes?: number | null, subtreeCount?: number | null, statsStale?: boolean | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } };

export type CreateFolderMutationVariables = Exact<{
  parentId?: InputMaybe<Scalars['ID']['input']>;
  name: Scalars['String']['input'];
}>;


export type CreateFolderMutation = { __typename?: 'Mutation', createFolder: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, updatedAt: string } };

export type RenameNodeMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  name: Scalars['String']['input'];
}>;


export type RenameNodeMutation = { __typename?: 'Mutation', renameNode: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, updatedAt: string } };

export type RenameNodesMutationVariables = Exact<{
  items: Array<RenameItem> | RenameItem;
}>;


export type RenameNodesMutation = { __typename?: 'Mutation', renameNodes: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, updatedAt: string }> };

export type MoveNodesMutationVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
  targetParentId?: InputMaybe<Scalars['ID']['input']>;
}>;


export type MoveNodesMutation = { __typename?: 'Mutation', moveNodes: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string }> };

export type DeleteNodesMutationVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
}>;


export type DeleteNodesMutation = { __typename?: 'Mutation', deleteNodes: boolean };

export type CopyNodesMutationVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
  targetParentId?: InputMaybe<Scalars['ID']['input']>;
}>;


export type CopyNodesMutation = { __typename?: 'Mutation', copyNodes: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string }> };

export type SearchNodesQueryVariables = Exact<{
  q: Scalars['String']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<SearchFilter>;
}>;


export type SearchNodesQuery = { __typename?: 'Query', searchNodes: { __typename?: 'NodePage', nextCursor?: string | null, total: number, items: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, updatedAt: string, path?: string | null, formerName?: string | null, descriptionHit?: string | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } }> } };

export type SearchContentQueryVariables = Exact<{
  q: Scalars['String']['input'];
  cursor?: InputMaybe<Scalars['String']['input']>;
  filter?: InputMaybe<SearchFilter>;
}>;


export type SearchContentQuery = { __typename?: 'Query', searchContent: { __typename?: 'ContentHitPage', nextCursor?: string | null, items: Array<{ __typename?: 'ContentHit', snippet: string, page?: number | null, node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, updatedAt: string, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } }, highlights: Array<{ __typename?: 'TextRange', start: number, length: number }> }> } };

export type QuickNodeFragment = { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, subtreeBytes?: number | null, subtreeCount?: number | null, statsStale?: boolean | null, updatedAt: string, openedAt?: string | null, starred: boolean, path?: string | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null }, playProgress?: { __typename?: 'PlayProgress', position: number, duration: number, finished: boolean, updatedAt: string } | null };

export type StarredNodesQueryVariables = Exact<{ [key: string]: never; }>;


export type StarredNodesQuery = { __typename?: 'Query', starredNodes: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, subtreeBytes?: number | null, subtreeCount?: number | null, statsStale?: boolean | null, updatedAt: string, openedAt?: string | null, starred: boolean, path?: string | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null }, playProgress?: { __typename?: 'PlayProgress', position: number, duration: number, finished: boolean, updatedAt: string } | null }> };

export type RecentFilesQueryVariables = Exact<{ [key: string]: never; }>;


export type RecentFilesQuery = { __typename?: 'Query', recentFiles: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, subtreeBytes?: number | null, subtreeCount?: number | null, statsStale?: boolean | null, updatedAt: string, openedAt?: string | null, starred: boolean, path?: string | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null }, playProgress?: { __typename?: 'PlayProgress', position: number, duration: number, finished: boolean, updatedAt: string } | null }> };

export type SetStarredMutationVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
  starred: Scalars['Boolean']['input'];
}>;


export type SetStarredMutation = { __typename?: 'Mutation', setStarred: Array<{ __typename?: 'Node', id: string, starred: boolean }> };

export type MarkOpenedMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type MarkOpenedMutation = { __typename?: 'Mutation', markOpened: boolean };

export type ClearRecentMutationVariables = Exact<{
  ids?: InputMaybe<Array<Scalars['ID']['input']> | Scalars['ID']['input']>;
}>;


export type ClearRecentMutation = { __typename?: 'Mutation', clearRecent: boolean };

export type FileVersionsQueryVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type FileVersionsQuery = { __typename?: 'Query', fileVersions: { __typename?: 'FileVersionList', keep: number, keepDays: number, items: Array<{ __typename?: 'FileVersion', id: string, size: number, savedAt: string, replacedAt: string, downloadUrl: string }> } };

export type NodeNameHistoryQueryVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type NodeNameHistoryQuery = { __typename?: 'Query', nodeNameHistory: Array<{ __typename?: 'NodeNameEntry', name: string, at: string, kind: string }> };

export type RestoreFileVersionMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RestoreFileVersionMutation = { __typename?: 'Mutation', restoreFileVersion: { __typename?: 'Node', id: string, size?: number | null, updatedAt: string } };

export type DeleteFileVersionsMutationVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
}>;


export type DeleteFileVersionsMutation = { __typename?: 'Mutation', deleteFileVersions: boolean };

export type PurgeFileVersionsMutationVariables = Exact<{
  nodeId?: InputMaybe<Scalars['ID']['input']>;
}>;


export type PurgeFileVersionsMutation = { __typename?: 'Mutation', purgeFileVersions: number };

export type TextFileQueryVariables = Exact<{
  nodeId: Scalars['ID']['input'];
}>;


export type TextFileQuery = { __typename?: 'Query', textFile: { __typename?: 'TextFile', content: string, sha256: string, size: number } };

export type SaveTextFileMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
  content: Scalars['String']['input'];
  baseSha256?: InputMaybe<Scalars['String']['input']>;
}>;


export type SaveTextFileMutation = { __typename?: 'Mutation', saveTextFile: { __typename?: 'Node', id: string, size?: number | null, sha256?: string | null, updatedAt: string } };

export type CreateTextFileMutationVariables = Exact<{
  parentId?: InputMaybe<Scalars['ID']['input']>;
  name: Scalars['String']['input'];
  content?: InputMaybe<Scalars['String']['input']>;
}>;


export type CreateTextFileMutation = { __typename?: 'Mutation', createTextFile: { __typename?: 'Node', id: string, name: string } };

export type NotificationsQueryVariables = Exact<{
  cursor?: InputMaybe<Scalars['String']['input']>;
  unreadOnly?: InputMaybe<Scalars['Boolean']['input']>;
}>;


export type NotificationsQuery = { __typename?: 'Query', notifications: { __typename?: 'NotificationPage', nextCursor?: string | null, items: Array<{ __typename?: 'Notification', id: string, kind: string, level: NotificationLevel, title: string, body: string, count: number, createdAt: string, updatedAt: string, read: boolean, target?: { __typename?: 'NotificationTarget', kind: NotificationTargetKind, id?: string | null, parentId?: string | null } | null }> } };

export type MarkNotificationsReadMutationVariables = Exact<{
  ids?: InputMaybe<Array<Scalars['ID']['input']> | Scalars['ID']['input']>;
}>;


export type MarkNotificationsReadMutation = { __typename?: 'Mutation', markNotificationsRead: number };

export type ClearNotificationsMutationVariables = Exact<{ [key: string]: never; }>;


export type ClearNotificationsMutation = { __typename?: 'Mutation', clearNotifications: number };

export type NotifyChannelFieldsFragment = { __typename?: 'NotifyChannel', id: string, kind: NotifyChannelKind, name: string, enabled: boolean, events: Array<string>, url: string, topic: string, hasSecret: boolean, secretHint: string, lastOkAt?: string | null, lastError?: string | null, lastErrorAt?: string | null, createdAt: string };

export type NotifyChannelsQueryVariables = Exact<{ [key: string]: never; }>;


export type NotifyChannelsQuery = { __typename?: 'Query', notifyChannels: Array<{ __typename?: 'NotifyChannel', id: string, kind: NotifyChannelKind, name: string, enabled: boolean, events: Array<string>, url: string, topic: string, hasSecret: boolean, secretHint: string, lastOkAt?: string | null, lastError?: string | null, lastErrorAt?: string | null, createdAt: string }> };

export type NotifyEventKindsQueryVariables = Exact<{ [key: string]: never; }>;


export type NotifyEventKindsQuery = { __typename?: 'Query', notifyEventKinds: Array<{ __typename?: 'NotifyEventKind', kind: string, label: string, defaultPush: boolean, adminOnly: boolean }> };

export type CreateNotifyChannelMutationVariables = Exact<{
  input: NotifyChannelInput;
}>;


export type CreateNotifyChannelMutation = { __typename?: 'Mutation', createNotifyChannel: { __typename?: 'NotifyChannel', id: string, kind: NotifyChannelKind, name: string, enabled: boolean, events: Array<string>, url: string, topic: string, hasSecret: boolean, secretHint: string, lastOkAt?: string | null, lastError?: string | null, lastErrorAt?: string | null, createdAt: string } };

export type UpdateNotifyChannelMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  input: NotifyChannelInput;
}>;


export type UpdateNotifyChannelMutation = { __typename?: 'Mutation', updateNotifyChannel: { __typename?: 'NotifyChannel', id: string, kind: NotifyChannelKind, name: string, enabled: boolean, events: Array<string>, url: string, topic: string, hasSecret: boolean, secretHint: string, lastOkAt?: string | null, lastError?: string | null, lastErrorAt?: string | null, createdAt: string } };

export type DeleteNotifyChannelMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type DeleteNotifyChannelMutation = { __typename?: 'Mutation', deleteNotifyChannel: boolean };

export type TestNotifyChannelMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type TestNotifyChannelMutation = { __typename?: 'Mutation', testNotifyChannel: boolean };

export type SessionsQueryVariables = Exact<{ [key: string]: never; }>;


export type SessionsQuery = { __typename?: 'Query', sessions: Array<{ __typename?: 'Session', familyId: string, userAgent: string, ip: string, createdAt: string, lastSeenAt: string, revokedAt?: string | null, active: boolean, current: boolean }> };

export type RevokeSessionMutationVariables = Exact<{
  familyId: Scalars['ID']['input'];
}>;


export type RevokeSessionMutation = { __typename?: 'Mutation', revokeSession: boolean };

export type CreateShareMutationVariables = Exact<{
  nodeId: Scalars['ID']['input'];
  password?: InputMaybe<Scalars['String']['input']>;
  expiresAt?: InputMaybe<Scalars['Time']['input']>;
  allowUpload?: InputMaybe<Scalars['Boolean']['input']>;
}>;


export type CreateShareMutation = { __typename?: 'Mutation', createShare: { __typename?: 'Share', id: string, token: string, hasPassword: boolean, allowUpload: boolean, expiresAt?: string | null, createdAt: string, node: { __typename?: 'Node', id: string, name: string, kind: NodeKind } } };

export type RevokeShareMutationVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type RevokeShareMutation = { __typename?: 'Mutation', revokeShare: boolean };

export type SetShareUploadMutationVariables = Exact<{
  id: Scalars['ID']['input'];
  allow: Scalars['Boolean']['input'];
}>;


export type SetShareUploadMutation = { __typename?: 'Mutation', setShareUpload: boolean };

export type MySharesQueryVariables = Exact<{ [key: string]: never; }>;


export type MySharesQuery = { __typename?: 'Query', myShares: Array<{ __typename?: 'Share', id: string, token: string, hasPassword: boolean, allowUpload: boolean, expiresAt?: string | null, createdAt: string, visitStats: { __typename?: 'ShareVisitStats', verifyCount: number, downloadCount: number, uploadCount: number, lastVisitAt?: string | null, lastVisitKind?: string | null }, node: { __typename?: 'Node', id: string, name: string, kind: NodeKind } }> };

export type ShareVisitsQueryVariables = Exact<{
  shareId: Scalars['ID']['input'];
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type ShareVisitsQuery = { __typename?: 'Query', shareVisits: Array<{ __typename?: 'ShareVisit', kind: string, ip?: string | null, userAgent?: string | null, detail?: string | null, createdAt: string }> };

export type ShareInfoQueryVariables = Exact<{
  token: Scalars['String']['input'];
}>;


export type ShareInfoQuery = { __typename?: 'Query', shareInfo: { __typename?: 'ShareInfo', token: string, name: string, kind: NodeKind, needPassword: boolean, expired: boolean, allowUpload: boolean, expiresAt?: string | null, size?: number | null, fileCount?: number | null } };

export type VerifySharePasswordMutationVariables = Exact<{
  token: Scalars['String']['input'];
  password: Scalars['String']['input'];
}>;


export type VerifySharePasswordMutation = { __typename?: 'Mutation', verifySharePassword: { __typename?: 'ShareAuth', accessToken: string } };

export type ShareRootQueryVariables = Exact<{ [key: string]: never; }>;


export type ShareRootQuery = { __typename?: 'Query', shareRoot: { __typename?: 'Node', id: string, name: string, kind: NodeKind, size?: number | null, updatedAt: string } };

export type ShareInitUploadMutationVariables = Exact<{
  parentId: Scalars['ID']['input'];
  name: Scalars['String']['input'];
  size: Scalars['Int64']['input'];
  uploaderName?: InputMaybe<Scalars['String']['input']>;
}>;


export type ShareInitUploadMutation = { __typename?: 'Mutation', shareInitUpload: { __typename?: 'UploadSession', id: string, partSize: number, uploadedParts: Array<number>, expiresAt: string, status: string, partUrls: Array<{ __typename?: 'PartUrl', partNumber: number, url: string }> } };

export type ShareUploadSessionQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type ShareUploadSessionQuery = { __typename?: 'Query', shareUploadSession: { __typename?: 'UploadSession', id: string, partSize: number, uploadedParts: Array<number>, expiresAt: string, status: string, partUrls: Array<{ __typename?: 'PartUrl', partNumber: number, url: string }> } };

export type ShareCompleteUploadMutationVariables = Exact<{
  sessionId: Scalars['ID']['input'];
  etags: Array<PartEtag> | PartEtag;
}>;


export type ShareCompleteUploadMutation = { __typename?: 'Mutation', shareCompleteUpload: { __typename?: 'Node', id: string, name: string, size?: number | null } };

export type ShareAbortUploadMutationVariables = Exact<{
  sessionId: Scalars['ID']['input'];
}>;


export type ShareAbortUploadMutation = { __typename?: 'Mutation', shareAbortUpload: boolean };

export type ShareEnsureFolderMutationVariables = Exact<{
  parentId: Scalars['ID']['input'];
  name: Scalars['String']['input'];
  uploaderName?: InputMaybe<Scalars['String']['input']>;
}>;


export type ShareEnsureFolderMutation = { __typename?: 'Mutation', shareEnsureFolder: { __typename?: 'Node', id: string, name: string } };

export type SpaceFileFieldsFragment = { __typename?: 'SpaceFile', path: string, category?: FileCategory | null, node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, updatedAt: string, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } };

export type SpaceOverviewQueryVariables = Exact<{ [key: string]: never; }>;


export type SpaceOverviewQuery = { __typename?: 'Query', spaceOverview: { __typename?: 'SpaceOverview', usedBytes: number, quotaBytes: number, trashFiles: number, trashBytes: number, duplicateGroups: number, duplicateBytes: number, versionFiles: number, versionBytes: number, byType: Array<{ __typename?: 'SpaceCategory', category: FileCategory, files: number, bytes: number }> } };

export type SpaceFoldersQueryVariables = Exact<{
  parentId?: InputMaybe<Scalars['ID']['input']>;
}>;


export type SpaceFoldersQuery = { __typename?: 'Query', spaceFolders: { __typename?: 'SpaceFolderLevel', path: string, looseFiles: number, looseBytes: number, folders: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, subtreeBytes?: number | null, subtreeCount?: number | null, statsStale?: boolean | null, updatedAt: string }> } };

export type SpaceLargeFilesQueryVariables = Exact<{
  category?: InputMaybe<FileCategory>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type SpaceLargeFilesQuery = { __typename?: 'Query', spaceLargeFiles: Array<{ __typename?: 'SpaceFile', path: string, category?: FileCategory | null, node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, updatedAt: string, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } }> };

export type SpaceStaleFilesQueryVariables = Exact<{
  days?: InputMaybe<Scalars['Int']['input']>;
  minSize?: InputMaybe<Scalars['Int64']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type SpaceStaleFilesQuery = { __typename?: 'Query', spaceStaleFiles: Array<{ __typename?: 'SpaceFile', path: string, category?: FileCategory | null, node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, updatedAt: string, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } }> };

export type SpaceDuplicatesQueryVariables = Exact<{
  offset?: InputMaybe<Scalars['Int']['input']>;
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type SpaceDuplicatesQuery = { __typename?: 'Query', spaceDuplicates: { __typename?: 'DuplicatePage', nextOffset?: number | null, items: Array<{ __typename?: 'DuplicateGroup', sha256: string, size: number, copies: number, files: Array<{ __typename?: 'SpaceFile', path: string, category?: FileCategory | null, node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, updatedAt: string, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } }> }> } };

export type SpaceEmptyFoldersQueryVariables = Exact<{
  limit?: InputMaybe<Scalars['Int']['input']>;
}>;


export type SpaceEmptyFoldersQuery = { __typename?: 'Query', spaceEmptyFolders: Array<{ __typename?: 'SpaceFile', path: string, category?: FileCategory | null, node: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, mime?: string | null, updatedAt: string, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } } }> };

export type SpaceIdleQueryVariables = Exact<{ [key: string]: never; }>;


export type SpaceIdleQuery = { __typename?: 'Query', spaceIdle: { __typename?: 'SpaceIdle', shares: Array<{ __typename?: 'IdleShare', id: string, token: string, nodeId: string, name: string, kind: NodeKind, expiresAt?: string | null, createdAt: string, lastVisitAt?: string | null, expired: boolean }>, links: Array<{ __typename?: 'IdleLink', id: string, nodeId: string, name: string, expiresAt?: string | null, createdAt: string, lastHitAt?: string | null, hits: number, expired: boolean }>, requests: Array<{ __typename?: 'IdleRequest', id: string, title: string, folderId: string, expiresAt: string, createdAt: string }> } };

export type AdminStorageQueryVariables = Exact<{ [key: string]: never; }>;


export type AdminStorageQuery = { __typename?: 'Query', adminStorage: { __typename?: 'AdminStorage', logicalBytes: number, physicalBytes: number, blobs: number, pendingGcBytes: number, derivativeBytes: number, derivatives: number, textIndexBytes: number, activityBytes: number } };

export type TrashQueryVariables = Exact<{
  cursor?: InputMaybe<Scalars['String']['input']>;
}>;


export type TrashQuery = { __typename?: 'Query', trash: { __typename?: 'NodePage', nextCursor?: string | null, total: number, items: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, updatedAt: string, deletedAt?: string | null, purgeAt?: string | null, preview: { __typename?: 'PreviewInfo', kind: PreviewKind, thumbUrl?: string | null } }> } };

export type RestoreNodesMutationVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
}>;


export type RestoreNodesMutation = { __typename?: 'Mutation', restoreNodes: Array<{ __typename?: 'Node', id: string, parentId?: string | null, name: string }> };

export type PurgeNodesMutationVariables = Exact<{
  ids: Array<Scalars['ID']['input']> | Scalars['ID']['input'];
}>;


export type PurgeNodesMutation = { __typename?: 'Mutation', purgeNodes: boolean };

export type PurgeTrashMutationVariables = Exact<{ [key: string]: never; }>;


export type PurgeTrashMutation = { __typename?: 'Mutation', purgeTrash: boolean };

export type InitUploadMutationVariables = Exact<{
  parentId?: InputMaybe<Scalars['ID']['input']>;
  name: Scalars['String']['input'];
  sha256: Scalars['String']['input'];
  size: Scalars['Int64']['input'];
  replace?: InputMaybe<Scalars['Boolean']['input']>;
}>;


export type InitUploadMutation = { __typename?: 'Mutation', initUpload: { __typename?: 'UploadInit', instant: boolean, node?: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, updatedAt: string } | null, session?: { __typename?: 'UploadSession', id: string, partSize: number, uploadedParts: Array<number>, expiresAt: string, status: string, partUrls: Array<{ __typename?: 'PartUrl', partNumber: number, url: string }> } | null } };

export type CompleteUploadMutationVariables = Exact<{
  sessionId: Scalars['ID']['input'];
  etags: Array<PartEtag> | PartEtag;
}>;


export type CompleteUploadMutation = { __typename?: 'Mutation', completeUpload: { __typename?: 'Node', id: string, parentId?: string | null, name: string, kind: NodeKind, size?: number | null, updatedAt: string } };

export type AbortUploadMutationVariables = Exact<{
  sessionId: Scalars['ID']['input'];
}>;


export type AbortUploadMutation = { __typename?: 'Mutation', abortUpload: boolean };

export type UploadSessionQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type UploadSessionQuery = { __typename?: 'Query', uploadSession: { __typename?: 'UploadSession', id: string, partSize: number, uploadedParts: Array<number>, expiresAt: string, status: string, partUrls: Array<{ __typename?: 'PartUrl', partNumber: number, url: string }> } };

export type NodeDownloadUrlQueryVariables = Exact<{
  id: Scalars['ID']['input'];
}>;


export type NodeDownloadUrlQuery = { __typename?: 'Query', node: { __typename?: 'Node', id: string, downloadUrl?: string | null } };

export class TypedDocumentString<TResult, TVariables>
  extends String
  implements DocumentTypeDecoration<TResult, TVariables>
{
  __apiType?: NonNullable<DocumentTypeDecoration<TResult, TVariables>['__apiType']>;
  private value: string;
  public __meta__?: Record<string, any> | undefined;

  constructor(value: string, __meta__?: Record<string, any> | undefined) {
    super(value);
    this.value = value;
    this.__meta__ = __meta__;
  }

  override toString(): string & DocumentTypeDecoration<TResult, TVariables> {
    return this.value;
  }
}
export const CapabilityFieldsFragmentDoc = new TypedDocumentString(`
    fragment CapabilityFields on CapabilityState {
  key
  label
  siteEnabled
  accountAllowed
  selfEnabled
  effective
  reason
}
    `, {"fragmentName":"CapabilityFields"}) as unknown as TypedDocumentString<CapabilityFieldsFragment, unknown>;
export const AccountUsageFieldsFragmentDoc = new TypedDocumentString(`
    fragment AccountUsageFields on AccountUsage {
  quotaBytes
  usedBytes
  fileCount
  folderCount
  trashCount
  trashBytes
  shareCount
  linkCount
  aiDays
  aiRequests
  aiInputTokens
  aiOutputTokens
  aiCost {
    amount
    currency
  }
  aiTokensToday
  aiByPurpose {
    purpose
    requests
    inputTokens
    outputTokens
    cost {
      amount
      currency
    }
  }
}
    `, {"fragmentName":"AccountUsageFields"}) as unknown as TypedDocumentString<AccountUsageFieldsFragment, unknown>;
export const AuditEntryFieldsFragmentDoc = new TypedDocumentString(`
    fragment AuditEntryFields on AuditEntry {
  id
  at
  actorId
  actorName
  via
  action
  targetKind
  targetId
  targetName
  changes
  summary
  ip
}
    `, {"fragmentName":"AuditEntryFields"}) as unknown as TypedDocumentString<AuditEntryFieldsFragment, unknown>;
export const ActivityFieldsFragmentDoc = new TypedDocumentString(`
    fragment ActivityFields on Activity {
  id
  at
  actor {
    kind
    ref
    label
  }
  batchId
  action
  nodeId
  node {
    id
    parentId
    name
    kind
  }
  nodeKind
  name
  parentPath
  fromPath
  toPath
  oldName
  newName
  files
  bytes
  note
  undoOf
  undoneAt
  undoable
}
    `, {"fragmentName":"ActivityFields"}) as unknown as TypedDocumentString<ActivityFieldsFragment, unknown>;
export const UndoResultFieldsFragmentDoc = new TypedDocumentString(`
    fragment UndoResultFields on UndoResult {
  done
  failed
  items {
    activity {
      ...ActivityFields
    }
    ok
    reason
  }
}
    fragment ActivityFields on Activity {
  id
  at
  actor {
    kind
    ref
    label
  }
  batchId
  action
  nodeId
  node {
    id
    parentId
    name
    kind
  }
  nodeKind
  name
  parentPath
  fromPath
  toPath
  oldName
  newName
  files
  bytes
  note
  undoOf
  undoneAt
  undoable
}`, {"fragmentName":"UndoResultFields"}) as unknown as TypedDocumentString<UndoResultFieldsFragment, unknown>;
export const AdminUserRowFragmentDoc = new TypedDocumentString(`
    fragment AdminUserRow on AdminUser {
  id
  username
  isAdmin
  disabled
  quotaBytes
  usedBytes
  aiTokensToday
  createdAt
  lastSeenAt
  fileCount
  activeSessions
}
    `, {"fragmentName":"AdminUserRow"}) as unknown as TypedDocumentString<AdminUserRowFragment, unknown>;
export const AiModelFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
    `, {"fragmentName":"AiModelFields"}) as unknown as TypedDocumentString<AiModelFieldsFragment, unknown>;
export const AiProviderFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}`, {"fragmentName":"AiProviderFields"}) as unknown as TypedDocumentString<AiProviderFieldsFragment, unknown>;
export const AiProviderDetailFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiProviderDetailFields on AiProvider {
  ...AiProviderFields
  allModels: modelList(all: true) {
    ...AiModelFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}`, {"fragmentName":"AiProviderDetailFields"}) as unknown as TypedDocumentString<AiProviderDetailFieldsFragment, unknown>;
export const AiCheckResultFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiCheckResultFields on AiCheckResult {
  ok
  status
  message
  latencyMs
  keyUnverified
  reply
  models {
    ...AiModelFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}`, {"fragmentName":"AiCheckResultFields"}) as unknown as TypedDocumentString<AiCheckResultFieldsFragment, unknown>;
export const AssistantAccessFieldsFragmentDoc = new TypedDocumentString(`
    fragment AssistantAccessFields on AssistantAccess {
  disabled
  groups {
    key
    label
    scopes
    permission
    defaultPermission
    outbound
  }
}
    `, {"fragmentName":"AssistantAccessFields"}) as unknown as TypedDocumentString<AssistantAccessFieldsFragment, unknown>;
export const AiConversationFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiConversationFields on AiConversation {
  id
  title
  providerId
  model
  entries
  runner
  runStatus
  inputTokens
  outputTokens
  cachedTokens
  cost {
    amount
    currency
  }
  direct
  scheduleId
  createdAt
  updatedAt
}
    `, {"fragmentName":"AiConversationFields"}) as unknown as TypedDocumentString<AiConversationFieldsFragment, unknown>;
export const AiRunFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiRunFields on AiRun {
  id
  conversationId
  status
  approval
  error
}
    `, {"fragmentName":"AiRunFields"}) as unknown as TypedDocumentString<AiRunFieldsFragment, unknown>;
export const AiVisionStatsFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiVisionStatsFields on AiVisionStats {
  recognized
  queued
  today
  failed
}
    `, {"fragmentName":"AiVisionStatsFields"}) as unknown as TypedDocumentString<AiVisionStatsFieldsFragment, unknown>;
export const AiVisionSettingsFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiVisionSettingsFields on AiVisionSettings {
  enabled
  providerId
  model
  dailyLimit
  estimate {
    amount
    currency
  }
  candidates {
    providerId
    providerName
    model
    name
    price {
      input
      output
      cacheRead
      currency
    }
  }
  paused
  stats {
    ...AiVisionStatsFields
  }
}
    fragment AiVisionStatsFields on AiVisionStats {
  recognized
  queued
  today
  failed
}`, {"fragmentName":"AiVisionSettingsFields"}) as unknown as TypedDocumentString<AiVisionSettingsFieldsFragment, unknown>;
export const AiVisionMineFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiVisionMineFields on AiVisionMine {
  siteEnabled
  enabled
  stats {
    ...AiVisionStatsFields
  }
}
    fragment AiVisionStatsFields on AiVisionStats {
  recognized
  queued
  today
  failed
}`, {"fragmentName":"AiVisionMineFields"}) as unknown as TypedDocumentString<AiVisionMineFieldsFragment, unknown>;
export const AiScheduleFieldsFragmentDoc = new TypedDocumentString(`
    fragment AiScheduleFields on AiSchedule {
  id
  title
  prompt
  providerId
  model
  rule {
    kind
    time
    weekdays
    day
  }
  tz
  enabled
  nextRunAt
  lastRunAt
  lastStatus
  lastError
  lastConversationId
  lastCost {
    amount
    currency
  }
  createdAt
  updatedAt
}
    `, {"fragmentName":"AiScheduleFields"}) as unknown as TypedDocumentString<AiScheduleFieldsFragment, unknown>;
export const ClipFieldsFragmentDoc = new TypedDocumentString(`
    fragment ClipFields on Clip {
  id
  url
  title
  site
  byline
  excerpt
  publishedAt
  node {
    id
    parentId
    name
    kind
  }
  assets {
    id
    name
  }
  words
  images
  readAt
  createdAt
}
    `, {"fragmentName":"ClipFields"}) as unknown as TypedDocumentString<ClipFieldsFragment, unknown>;
export const FileRequestFieldsFragmentDoc = new TypedDocumentString(`
    fragment FileRequestFields on FileRequest {
  id
  token
  title
  note
  hasPassword
  requireName
  groupByUploader
  maxFileSize
  maxTotalBytes
  maxFiles
  expiresAt
  createdAt
  fileCount
  totalBytes
  uploaderCount
  newCount
  lastUploadAt
  folder {
    id
    name
    parentId
  }
}
    `, {"fragmentName":"FileRequestFields"}) as unknown as TypedDocumentString<FileRequestFieldsFragment, unknown>;
export const CollectSessionFieldsFragmentDoc = new TypedDocumentString(`
    fragment CollectSessionFields on UploadSession {
  id
  partSize
  partUrls {
    partNumber
    url
  }
  uploadedParts
  expiresAt
  status
}
    `, {"fragmentName":"CollectSessionFields"}) as unknown as TypedDocumentString<CollectSessionFieldsFragment, unknown>;
export const NodeDescriptionFieldsFragmentDoc = new TypedDocumentString(`
    fragment NodeDescriptionFields on NodeDescription {
  text
  source
  aiModel
  updatedAt
}
    `, {"fragmentName":"NodeDescriptionFields"}) as unknown as TypedDocumentString<NodeDescriptionFieldsFragment, unknown>;
export const FeedFieldsFragmentDoc = new TypedDocumentString(`
    fragment FeedFields on Feed {
  id
  kind
  url
  title
  siteUrl
  folder {
    id
    parentId
    name
  }
  folderPath
  mode
  includeWords
  excludeWords
  assetPattern
  prerelease
  keepLast
  intervalMinutes
  enabled
  lastCheckedAt
  lastOkAt
  lastError
  failCount
  nextCheckAt
  createdAt
  itemCount
  newCount
  latestAt
}
    `, {"fragmentName":"FeedFields"}) as unknown as TypedDocumentString<FeedFieldsFragment, unknown>;
export const FeedItemFieldsFragmentDoc = new TypedDocumentString(`
    fragment FeedItemFields on FeedItem {
  id
  title
  url
  enclosureUrl
  enclosureType
  enclosureSize
  publishedAt
  state
  error
  node {
    id
    parentId
    name
    kind
  }
  jobId
  createdAt
}
    `, {"fragmentName":"FeedItemFields"}) as unknown as TypedDocumentString<FeedItemFieldsFragment, unknown>;
export const JobFieldsFragmentDoc = new TypedDocumentString(`
    fragment JobFields on Job {
  id
  kind
  status
  title
  url
  parentId
  bytesDone
  bytesTotal
  filesDone
  filesTotal
  filesSkipped
  errorCode
  errorMessage
  attempts
  source
  createdAt
  startedAt
  finishedAt
  result {
    id
    name
    kind
    parentId
  }
}
    `, {"fragmentName":"JobFields"}) as unknown as TypedDocumentString<JobFieldsFragment, unknown>;
export const LinkUsageFieldsFragmentDoc = new TypedDocumentString(`
    fragment LinkUsageFields on LinkUsage {
  hits
  bytes
  blocked
}
    `, {"fragmentName":"LinkUsageFields"}) as unknown as TypedDocumentString<LinkUsageFieldsFragment, unknown>;
export const DirectLinkFieldsFragmentDoc = new TypedDocumentString(`
    fragment DirectLinkFields on DirectLink {
  id
  token
  path
  url
  nodeId
  name
  mime
  size
  status
  pauseReason
  source
  createdAt
  expiresAt
  refererHosts
  allowNoReferer
  dailyBytesCap
  autoPause
  hasGps
  hitsTotal
  bytesTotal
  lastHitAt
  today {
    ...LinkUsageFields
  }
  last30Days {
    ...LinkUsageFields
  }
}
    fragment LinkUsageFields on LinkUsage {
  hits
  bytes
  blocked
}`, {"fragmentName":"DirectLinkFields"}) as unknown as TypedDocumentString<DirectLinkFieldsFragment, unknown>;
export const LinkPrefsFieldsFragmentDoc = new TypedDocumentString(`
    fragment LinkPrefsFields on LinkPrefs {
  refererHosts
  allowNoReferer
  imageFolder
  stripGps
  dailyBytesCapDefault
  monthlyBytesCap
  monthlyBytesUsed
}
    `, {"fragmentName":"LinkPrefsFields"}) as unknown as TypedDocumentString<LinkPrefsFieldsFragment, unknown>;
export const RemuxFieldsFragmentDoc = new TypedDocumentString(`
    fragment RemuxFields on RemuxInfo {
  status
  progress
  url
  direct
  message
  subtitles {
    label
    lang
    url
    default
  }
}
    `, {"fragmentName":"RemuxFields"}) as unknown as TypedDocumentString<RemuxFieldsFragment, unknown>;
export const PlayProgressFieldsFragmentDoc = new TypedDocumentString(`
    fragment PlayProgressFields on PlayProgress {
  position
  duration
  finished
  updatedAt
}
    `, {"fragmentName":"PlayProgressFields"}) as unknown as TypedDocumentString<PlayProgressFieldsFragment, unknown>;
export const QuickNodeFragmentDoc = new TypedDocumentString(`
    fragment QuickNode on Node {
  id
  parentId
  name
  kind
  size
  subtreeBytes
  subtreeCount
  statsStale
  updatedAt
  openedAt
  starred
  path
  preview {
    kind
    thumbUrl
  }
  playProgress {
    ...PlayProgressFields
  }
}
    fragment PlayProgressFields on PlayProgress {
  position
  duration
  finished
  updatedAt
}`, {"fragmentName":"QuickNode"}) as unknown as TypedDocumentString<QuickNodeFragment, unknown>;
export const NotifyChannelFieldsFragmentDoc = new TypedDocumentString(`
    fragment NotifyChannelFields on NotifyChannel {
  id
  kind
  name
  enabled
  events
  url
  topic
  hasSecret
  secretHint
  lastOkAt
  lastError
  lastErrorAt
  createdAt
}
    `, {"fragmentName":"NotifyChannelFields"}) as unknown as TypedDocumentString<NotifyChannelFieldsFragment, unknown>;
export const SpaceFileFieldsFragmentDoc = new TypedDocumentString(`
    fragment SpaceFileFields on SpaceFile {
  node {
    id
    parentId
    name
    kind
    size
    mime
    updatedAt
    preview {
      kind
      thumbUrl
    }
  }
  path
  category
}
    `, {"fragmentName":"SpaceFileFields"}) as unknown as TypedDocumentString<SpaceFileFieldsFragment, unknown>;
export const MyAccountDocument = new TypedDocumentString(`
    query MyAccount {
  myAccount {
    username
    isAdmin
    createdAt
    usage {
      ...AccountUsageFields
    }
    capabilities {
      ...CapabilityFields
    }
  }
}
    fragment CapabilityFields on CapabilityState {
  key
  label
  siteEnabled
  accountAllowed
  selfEnabled
  effective
  reason
}
fragment AccountUsageFields on AccountUsage {
  quotaBytes
  usedBytes
  fileCount
  folderCount
  trashCount
  trashBytes
  shareCount
  linkCount
  aiDays
  aiRequests
  aiInputTokens
  aiOutputTokens
  aiCost {
    amount
    currency
  }
  aiTokensToday
  aiByPurpose {
    purpose
    requests
    inputTokens
    outputTokens
    cost {
      amount
      currency
    }
  }
}`) as unknown as TypedDocumentString<MyAccountQuery, MyAccountQueryVariables>;
export const MyAuditLogDocument = new TypedDocumentString(`
    query MyAuditLog($cursor: String, $limit: Int) {
  myAuditLog(cursor: $cursor, limit: $limit) {
    items {
      ...AuditEntryFields
    }
    nextCursor
  }
}
    fragment AuditEntryFields on AuditEntry {
  id
  at
  actorId
  actorName
  via
  action
  targetKind
  targetId
  targetName
  changes
  summary
  ip
}`) as unknown as TypedDocumentString<MyAuditLogQuery, MyAuditLogQueryVariables>;
export const SetMyCapabilityDocument = new TypedDocumentString(`
    mutation SetMyCapability($key: Capability!, $enabled: Boolean!) {
  setMyCapability(key: $key, enabled: $enabled) {
    ...CapabilityFields
  }
}
    fragment CapabilityFields on CapabilityState {
  key
  label
  siteEnabled
  accountAllowed
  selfEnabled
  effective
  reason
}`) as unknown as TypedDocumentString<SetMyCapabilityMutation, SetMyCapabilityMutationVariables>;
export const ActivitiesDocument = new TypedDocumentString(`
    query Activities($filter: ActivityFilter, $cursor: String, $limit: Int) {
  activities(filter: $filter, cursor: $cursor, limit: $limit) {
    items {
      ...ActivityFields
    }
    nextCursor
  }
}
    fragment ActivityFields on Activity {
  id
  at
  actor {
    kind
    ref
    label
  }
  batchId
  action
  nodeId
  node {
    id
    parentId
    name
    kind
  }
  nodeKind
  name
  parentPath
  fromPath
  toPath
  oldName
  newName
  files
  bytes
  note
  undoOf
  undoneAt
  undoable
}`) as unknown as TypedDocumentString<ActivitiesQuery, ActivitiesQueryVariables>;
export const ActivityActorsDocument = new TypedDocumentString(`
    query ActivityActors {
  activityActors {
    actor {
      kind
      ref
      label
    }
    total
    lastAt
  }
}
    `) as unknown as TypedDocumentString<ActivityActorsQuery, ActivityActorsQueryVariables>;
export const UndoPreviewDocument = new TypedDocumentString(`
    query UndoPreview($selection: UndoSelection!) {
  undoPreview(selection: $selection) {
    ...UndoResultFields
  }
}
    fragment ActivityFields on Activity {
  id
  at
  actor {
    kind
    ref
    label
  }
  batchId
  action
  nodeId
  node {
    id
    parentId
    name
    kind
  }
  nodeKind
  name
  parentPath
  fromPath
  toPath
  oldName
  newName
  files
  bytes
  note
  undoOf
  undoneAt
  undoable
}
fragment UndoResultFields on UndoResult {
  done
  failed
  items {
    activity {
      ...ActivityFields
    }
    ok
    reason
  }
}`) as unknown as TypedDocumentString<UndoPreviewQuery, UndoPreviewQueryVariables>;
export const UndoActivitiesDocument = new TypedDocumentString(`
    mutation UndoActivities($selection: UndoSelection!) {
  undoActivities(selection: $selection) {
    ...UndoResultFields
  }
}
    fragment ActivityFields on Activity {
  id
  at
  actor {
    kind
    ref
    label
  }
  batchId
  action
  nodeId
  node {
    id
    parentId
    name
    kind
  }
  nodeKind
  name
  parentPath
  fromPath
  toPath
  oldName
  newName
  files
  bytes
  note
  undoOf
  undoneAt
  undoable
}
fragment UndoResultFields on UndoResult {
  done
  failed
  items {
    activity {
      ...ActivityFields
    }
    ok
    reason
  }
}`) as unknown as TypedDocumentString<UndoActivitiesMutation, UndoActivitiesMutationVariables>;
export const AdminUsersDocument = new TypedDocumentString(`
    query AdminUsers {
  adminUsers {
    id
    username
    isAdmin
    disabled
    quotaBytes
    usedBytes
    aiTokensToday
    createdAt
  }
}
    `) as unknown as TypedDocumentString<AdminUsersQuery, AdminUsersQueryVariables>;
export const AdminOverviewDocument = new TypedDocumentString(`
    query AdminOverview {
  adminOverview {
    userCount
    totalUsedBytes
    blobCount
    blobBytes
    taskCounts {
      status
      count
    }
    contentIndex {
      enabled
      done
      empty
      truncated
      unsupported
      failed
      pending
      textBytes
    }
  }
}
    `) as unknown as TypedDocumentString<AdminOverviewQuery, AdminOverviewQueryVariables>;
export const AdminCreateUserDocument = new TypedDocumentString(`
    mutation AdminCreateUser($username: String!, $password: String!, $quotaBytes: Int64) {
  adminCreateUser(
    username: $username
    password: $password
    quotaBytes: $quotaBytes
  ) {
    id
    username
    disabled
    quotaBytes
    usedBytes
  }
}
    `) as unknown as TypedDocumentString<AdminCreateUserMutation, AdminCreateUserMutationVariables>;
export const AdminSetQuotaDocument = new TypedDocumentString(`
    mutation AdminSetQuota($userId: ID!, $quotaBytes: Int64!) {
  adminSetQuota(userId: $userId, quotaBytes: $quotaBytes) {
    id
    quotaBytes
  }
}
    `) as unknown as TypedDocumentString<AdminSetQuotaMutation, AdminSetQuotaMutationVariables>;
export const AdminSetDisabledDocument = new TypedDocumentString(`
    mutation AdminSetDisabled($userId: ID!, $disabled: Boolean!) {
  adminSetDisabled(userId: $userId, disabled: $disabled) {
    id
    disabled
  }
}
    `) as unknown as TypedDocumentString<AdminSetDisabledMutation, AdminSetDisabledMutationVariables>;
export const AdminResetPasswordDocument = new TypedDocumentString(`
    mutation AdminResetPassword($userId: ID!) {
  adminResetPassword(userId: $userId)
}
    `) as unknown as TypedDocumentString<AdminResetPasswordMutation, AdminResetPasswordMutationVariables>;
export const AdminRetryFailedTasksDocument = new TypedDocumentString(`
    mutation AdminRetryFailedTasks {
  adminRetryFailedTasks
}
    `) as unknown as TypedDocumentString<AdminRetryFailedTasksMutation, AdminRetryFailedTasksMutationVariables>;
export const AdminBackupDocument = new TypedDocumentString(`
    query AdminBackup {
  adminBackup {
    lastOkAt
    stale
    problem
    problemLevel
    lastRun {
      startedAt
      finishedAt
      ok
      error
      mode
      localBytes
      dbBytes
      offsite {
        target
        ok
        error
        lastOkAt
        freeBytes
        totalBytes
        usedBytes
        snapshots
        oldest
        newest
      }
    }
  }
}
    `) as unknown as TypedDocumentString<AdminBackupQuery, AdminBackupQueryVariables>;
export const AdminSiteSettingsDocument = new TypedDocumentString(`
    query AdminSiteSettings {
  adminSiteSettings {
    autoRename
    aiDescribe
  }
}
    `) as unknown as TypedDocumentString<AdminSiteSettingsQuery, AdminSiteSettingsQueryVariables>;
export const AdminSetSiteSettingsDocument = new TypedDocumentString(`
    mutation AdminSetSiteSettings($input: SiteSettingsInput!) {
  adminSetSiteSettings(input: $input) {
    autoRename
    aiDescribe
  }
}
    `) as unknown as TypedDocumentString<AdminSetSiteSettingsMutation, AdminSetSiteSettingsMutationVariables>;
export const AdminUserListDocument = new TypedDocumentString(`
    query AdminUserList($filter: AdminUserFilter, $cursor: String, $limit: Int) {
  adminUserList(filter: $filter, cursor: $cursor, limit: $limit) {
    items {
      ...AdminUserRow
    }
    total
    nextCursor
  }
}
    fragment AdminUserRow on AdminUser {
  id
  username
  isAdmin
  disabled
  quotaBytes
  usedBytes
  aiTokensToday
  createdAt
  lastSeenAt
  fileCount
  activeSessions
}`) as unknown as TypedDocumentString<AdminUserListQuery, AdminUserListQueryVariables>;
export const AdminUserDetailDocument = new TypedDocumentString(`
    query AdminUserDetail($id: ID!) {
  adminUserDetail(id: $id) {
    user {
      ...AdminUserRow
    }
    usage {
      ...AccountUsageFields
    }
    capabilities {
      ...CapabilityFields
    }
    sessions {
      familyId
      userAgent
      ip
      createdAt
      lastSeenAt
      revokedAt
      active
      current
    }
    recentAudit {
      ...AuditEntryFields
    }
    revokeAdminBlocked
  }
}
    fragment CapabilityFields on CapabilityState {
  key
  label
  siteEnabled
  accountAllowed
  selfEnabled
  effective
  reason
}
fragment AccountUsageFields on AccountUsage {
  quotaBytes
  usedBytes
  fileCount
  folderCount
  trashCount
  trashBytes
  shareCount
  linkCount
  aiDays
  aiRequests
  aiInputTokens
  aiOutputTokens
  aiCost {
    amount
    currency
  }
  aiTokensToday
  aiByPurpose {
    purpose
    requests
    inputTokens
    outputTokens
    cost {
      amount
      currency
    }
  }
}
fragment AuditEntryFields on AuditEntry {
  id
  at
  actorId
  actorName
  via
  action
  targetKind
  targetId
  targetName
  changes
  summary
  ip
}
fragment AdminUserRow on AdminUser {
  id
  username
  isAdmin
  disabled
  quotaBytes
  usedBytes
  aiTokensToday
  createdAt
  lastSeenAt
  fileCount
  activeSessions
}`) as unknown as TypedDocumentString<AdminUserDetailQuery, AdminUserDetailQueryVariables>;
export const AdminUsageDocument = new TypedDocumentString(`
    query AdminUsage($days: Int) {
  adminUsage(days: $days) {
    userCount
    disabledCount
    adminCount
    quotaBytes
    usedBytes
    blobBytes
    fileCount
    folderCount
    aiDays
    aiRequests
    aiInputTokens
    aiOutputTokens
    aiCost {
      amount
      currency
    }
    aiByPurpose {
      purpose
      requests
      inputTokens
      outputTokens
      cost {
        amount
        currency
      }
    }
    topStorage {
      ...AdminUserRow
    }
    topAi {
      user {
        id
        username
        isAdmin
        disabled
      }
      requests
      inputTokens
      outputTokens
      cost {
        amount
        currency
      }
    }
  }
}
    fragment AdminUserRow on AdminUser {
  id
  username
  isAdmin
  disabled
  quotaBytes
  usedBytes
  aiTokensToday
  createdAt
  lastSeenAt
  fileCount
  activeSessions
}`) as unknown as TypedDocumentString<AdminUsageQuery, AdminUsageQueryVariables>;
export const AdminAuditLogDocument = new TypedDocumentString(`
    query AdminAuditLog($filter: AuditFilter, $cursor: String, $limit: Int) {
  adminAuditLog(filter: $filter, cursor: $cursor, limit: $limit) {
    items {
      ...AuditEntryFields
    }
    nextCursor
  }
}
    fragment AuditEntryFields on AuditEntry {
  id
  at
  actorId
  actorName
  via
  action
  targetKind
  targetId
  targetName
  changes
  summary
  ip
}`) as unknown as TypedDocumentString<AdminAuditLogQuery, AdminAuditLogQueryVariables>;
export const AdminSetAdminDocument = new TypedDocumentString(`
    mutation AdminSetAdmin($userId: ID!, $admin: Boolean!) {
  adminSetAdmin(userId: $userId, admin: $admin) {
    ...AdminUserRow
  }
}
    fragment AdminUserRow on AdminUser {
  id
  username
  isAdmin
  disabled
  quotaBytes
  usedBytes
  aiTokensToday
  createdAt
  lastSeenAt
  fileCount
  activeSessions
}`) as unknown as TypedDocumentString<AdminSetAdminMutation, AdminSetAdminMutationVariables>;
export const AdminSetCapabilityDocument = new TypedDocumentString(`
    mutation AdminSetCapability($userId: ID!, $key: Capability!, $allowed: Boolean!) {
  adminSetCapability(userId: $userId, key: $key, allowed: $allowed) {
    ...CapabilityFields
  }
}
    fragment CapabilityFields on CapabilityState {
  key
  label
  siteEnabled
  accountAllowed
  selfEnabled
  effective
  reason
}`) as unknown as TypedDocumentString<AdminSetCapabilityMutation, AdminSetCapabilityMutationVariables>;
export const AdminRevokeSessionDocument = new TypedDocumentString(`
    mutation AdminRevokeSession($userId: ID!, $familyId: ID!) {
  adminRevokeSession(userId: $userId, familyId: $familyId)
}
    `) as unknown as TypedDocumentString<AdminRevokeSessionMutation, AdminRevokeSessionMutationVariables>;
export const AdminRevokeAllSessionsDocument = new TypedDocumentString(`
    mutation AdminRevokeAllSessions($userId: ID!) {
  adminRevokeAllSessions(userId: $userId)
}
    `) as unknown as TypedDocumentString<AdminRevokeAllSessionsMutation, AdminRevokeAllSessionsMutationVariables>;
export const AppPasswordsDocument = new TypedDocumentString(`
    query AppPasswords {
  appPasswords {
    id
    name
    createdAt
    lastUsedAt
  }
}
    `) as unknown as TypedDocumentString<AppPasswordsQuery, AppPasswordsQueryVariables>;
export const CreateAppPasswordDocument = new TypedDocumentString(`
    mutation CreateAppPassword($name: String!) {
  createAppPassword(name: $name)
}
    `) as unknown as TypedDocumentString<CreateAppPasswordMutation, CreateAppPasswordMutationVariables>;
export const RevokeAppPasswordDocument = new TypedDocumentString(`
    mutation RevokeAppPassword($id: ID!) {
  revokeAppPassword(id: $id)
}
    `) as unknown as TypedDocumentString<RevokeAppPasswordMutation, RevokeAppPasswordMutationVariables>;
export const ArchiveInfoDocument = new TypedDocumentString(`
    query ArchiveInfo($nodeId: ID!) {
  archiveInfo(nodeId: $nodeId) {
    status
    format
    entryCount
    fileCount
    totalSize
    solid
    encrypted
    error
  }
}
    `) as unknown as TypedDocumentString<ArchiveInfoQuery, ArchiveInfoQueryVariables>;
export const ArchiveEntriesDocument = new TypedDocumentString(`
    query ArchiveEntries($nodeId: ID!, $path: String, $cursor: String) {
  archiveEntries(nodeId: $nodeId, path: $path, cursor: $cursor) {
    items {
      idx
      path
      name
      isDir
      size
      modifiedAt
      flag
      previewable
      downloadable
    }
    nextCursor
    total
  }
}
    `) as unknown as TypedDocumentString<ArchiveEntriesQuery, ArchiveEntriesQueryVariables>;
export const ExtractArchiveDocument = new TypedDocumentString(`
    mutation ExtractArchive($nodeId: ID!, $base: String, $paths: [String!], $parentId: ID) {
  extractArchive(nodeId: $nodeId, base: $base, paths: $paths, parentId: $parentId) {
    id
    status
    title
  }
}
    `) as unknown as TypedDocumentString<ExtractArchiveMutation, ExtractArchiveMutationVariables>;
export const AiProvidersDocument = new TypedDocumentString(`
    query AiProviders {
  aiProviders {
    ...AiProviderFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<AiProvidersQuery, AiProvidersQueryVariables>;
export const AdminAiProvidersDocument = new TypedDocumentString(`
    query AdminAiProviders {
  adminAiProviders {
    ...AiProviderFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<AdminAiProvidersQuery, AdminAiProvidersQueryVariables>;
export const AiProviderKeyDocument = new TypedDocumentString(`
    query AiProviderKey($id: ID!) {
  aiProviderKey(id: $id)
}
    `) as unknown as TypedDocumentString<AiProviderKeyQuery, AiProviderKeyQueryVariables>;
export const CreateAiProviderDocument = new TypedDocumentString(`
    mutation CreateAiProvider($input: AiProviderInput!) {
  createAiProvider(input: $input) {
    ...AiProviderFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<CreateAiProviderMutation, CreateAiProviderMutationVariables>;
export const AdminCreateAiProviderDocument = new TypedDocumentString(`
    mutation AdminCreateAiProvider($input: AiProviderInput!) {
  adminCreateAiProvider(input: $input) {
    ...AiProviderFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<AdminCreateAiProviderMutation, AdminCreateAiProviderMutationVariables>;
export const UpdateAiProviderDocument = new TypedDocumentString(`
    mutation UpdateAiProvider($id: ID!, $input: AiProviderInput!) {
  updateAiProvider(id: $id, input: $input) {
    ...AiProviderFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<UpdateAiProviderMutation, UpdateAiProviderMutationVariables>;
export const DeleteAiProviderDocument = new TypedDocumentString(`
    mutation DeleteAiProvider($id: ID!) {
  deleteAiProvider(id: $id)
}
    `) as unknown as TypedDocumentString<DeleteAiProviderMutation, DeleteAiProviderMutationVariables>;
export const SetAiProviderStateDocument = new TypedDocumentString(`
    mutation SetAiProviderState($id: ID!, $on: Boolean!) {
  setAiProviderState(id: $id, on: $on) {
    ...AiProviderFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<SetAiProviderStateMutation, SetAiProviderStateMutationVariables>;
export const ReorderAiProvidersDocument = new TypedDocumentString(`
    mutation ReorderAiProviders($ids: [ID!]!) {
  reorderAiProviders(ids: $ids)
}
    `) as unknown as TypedDocumentString<ReorderAiProvidersMutation, ReorderAiProvidersMutationVariables>;
export const AiProviderDocument = new TypedDocumentString(`
    query AiProvider($id: ID!) {
  aiProvider(id: $id) {
    ...AiProviderDetailFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}
fragment AiProviderDetailFields on AiProvider {
  ...AiProviderFields
  allModels: modelList(all: true) {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<AiProviderQuery, AiProviderQueryVariables>;
export const CheckAiProviderDocument = new TypedDocumentString(`
    mutation CheckAiProvider($id: ID, $draft: AiProviderInput) {
  checkAiProvider(id: $id, draft: $draft) {
    ...AiCheckResultFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiCheckResultFields on AiCheckResult {
  ok
  status
  message
  latencyMs
  keyUnverified
  reply
  models {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<CheckAiProviderMutation, CheckAiProviderMutationVariables>;
export const SyncAiModelsDocument = new TypedDocumentString(`
    mutation SyncAiModels($id: ID!) {
  syncAiModels(id: $id) {
    ...AiProviderDetailFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}
fragment AiProviderDetailFields on AiProvider {
  ...AiProviderFields
  allModels: modelList(all: true) {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<SyncAiModelsMutation, SyncAiModelsMutationVariables>;
export const AddAiModelsDocument = new TypedDocumentString(`
    mutation AddAiModels($providerId: ID!, $ids: [String!]!) {
  addAiModels(providerId: $providerId, ids: $ids) {
    ...AiProviderDetailFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}
fragment AiProviderDetailFields on AiProvider {
  ...AiProviderFields
  allModels: modelList(all: true) {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<AddAiModelsMutation, AddAiModelsMutationVariables>;
export const UpdateAiModelsDocument = new TypedDocumentString(`
    mutation UpdateAiModels($providerId: ID!, $changes: [AiModelChange!]!) {
  updateAiModels(providerId: $providerId, changes: $changes) {
    ...AiProviderDetailFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}
fragment AiProviderDetailFields on AiProvider {
  ...AiProviderFields
  allModels: modelList(all: true) {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<UpdateAiModelsMutation, UpdateAiModelsMutationVariables>;
export const ReorderAiModelsDocument = new TypedDocumentString(`
    mutation ReorderAiModels($providerId: ID!, $ids: [String!]!) {
  reorderAiModels(providerId: $providerId, ids: $ids) {
    ...AiProviderDetailFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}
fragment AiProviderDetailFields on AiProvider {
  ...AiProviderFields
  allModels: modelList(all: true) {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<ReorderAiModelsMutation, ReorderAiModelsMutationVariables>;
export const MarkAiModelsReviewedDocument = new TypedDocumentString(`
    mutation MarkAiModelsReviewed($providerId: ID!) {
  markAiModelsReviewed(providerId: $providerId)
}
    `) as unknown as TypedDocumentString<MarkAiModelsReviewedMutation, MarkAiModelsReviewedMutationVariables>;
export const TestAiModelDocument = new TypedDocumentString(`
    mutation TestAiModel($providerId: ID!, $model: String!) {
  testAiModel(providerId: $providerId, model: $model) {
    ...AiCheckResultFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiCheckResultFields on AiCheckResult {
  ok
  status
  message
  latencyMs
  keyUnverified
  reply
  models {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<TestAiModelMutation, TestAiModelMutationVariables>;
export const RefreshAiBalanceDocument = new TypedDocumentString(`
    mutation RefreshAiBalance($id: ID!) {
  refreshAiBalance(id: $id) {
    ...AiProviderDetailFields
  }
}
    fragment AiModelFields on AiModel {
  id
  name
  enabled
  source
  isNew
  missing
  vision
  tools
  reasoning
  contextWindow
  maxOutput
  price {
    input
    output
    cacheRead
    currency
  }
  thinking
  metaSource
  overridden
}
fragment AiProviderFields on AiProvider {
  id
  name
  kind
  baseUrl
  models
  hasKey
  site
  dailyTokens
  usedTokens
  state
  stateReason
  stateAt
  sort
  modelCount
  newModels
  syncedAt
  health {
    lastOkAt
    lastErrorAt
    lastError
    latencyMs
  }
  balance {
    amount
    used
    currency
    unlimited
    at
    alert
    low
  }
  updatedAt
  modelList {
    ...AiModelFields
  }
}
fragment AiProviderDetailFields on AiProvider {
  ...AiProviderFields
  allModels: modelList(all: true) {
    ...AiModelFields
  }
}`) as unknown as TypedDocumentString<RefreshAiBalanceMutation, RefreshAiBalanceMutationVariables>;
export const AiUsageReportDocument = new TypedDocumentString(`
    query AiUsageReport($providerId: ID!, $days: Int) {
  aiUsageReport(providerId: $providerId, days: $days) {
    day
    userId
    userName
    model
    purpose
    requests
    inputTokens
    cachedTokens
    outputTokens
    cost
    currency
    estimated
  }
}
    `) as unknown as TypedDocumentString<AiUsageReportQuery, AiUsageReportQueryVariables>;
export const AiPickerPrefsDocument = new TypedDocumentString(`
    query AiPickerPrefs {
  aiDefaultModel {
    providerId
    model
  }
  aiFavorites
}
    `) as unknown as TypedDocumentString<AiPickerPrefsQuery, AiPickerPrefsQueryVariables>;
export const SetAiDefaultModelDocument = new TypedDocumentString(`
    mutation SetAiDefaultModel($providerId: ID!, $model: String!) {
  setAiDefaultModel(providerId: $providerId, model: $model) {
    providerId
    model
  }
}
    `) as unknown as TypedDocumentString<SetAiDefaultModelMutation, SetAiDefaultModelMutationVariables>;
export const SetAiFavoritesDocument = new TypedDocumentString(`
    mutation SetAiFavorites($keys: [String!]!) {
  setAiFavorites(keys: $keys)
}
    `) as unknown as TypedDocumentString<SetAiFavoritesMutation, SetAiFavoritesMutationVariables>;
export const AssistantAccessDocument = new TypedDocumentString(`
    query AssistantAccess {
  assistantAccess {
    ...AssistantAccessFields
  }
}
    fragment AssistantAccessFields on AssistantAccess {
  disabled
  groups {
    key
    label
    scopes
    permission
    defaultPermission
    outbound
  }
}`) as unknown as TypedDocumentString<AssistantAccessQuery, AssistantAccessQueryVariables>;
export const SetAssistantAccessDocument = new TypedDocumentString(`
    mutation SetAssistantAccess($disabled: Boolean!, $groups: [AssistantGroupInput!]!) {
  setAssistantAccess(disabled: $disabled, groups: $groups) {
    ...AssistantAccessFields
  }
}
    fragment AssistantAccessFields on AssistantAccess {
  disabled
  groups {
    key
    label
    scopes
    permission
    defaultPermission
    outbound
  }
}`) as unknown as TypedDocumentString<SetAssistantAccessMutation, SetAssistantAccessMutationVariables>;
export const AiConversationsDocument = new TypedDocumentString(`
    query AiConversations($before: Time, $limit: Int) {
  aiConversations(before: $before, limit: $limit) {
    ...AiConversationFields
  }
}
    fragment AiConversationFields on AiConversation {
  id
  title
  providerId
  model
  entries
  runner
  runStatus
  inputTokens
  outputTokens
  cachedTokens
  cost {
    amount
    currency
  }
  direct
  scheduleId
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<AiConversationsQuery, AiConversationsQueryVariables>;
export const AiConversationDocument = new TypedDocumentString(`
    query AiConversation($id: ID!) {
  aiConversation(id: $id) {
    ...AiConversationFields
  }
}
    fragment AiConversationFields on AiConversation {
  id
  title
  providerId
  model
  entries
  runner
  runStatus
  inputTokens
  outputTokens
  cachedTokens
  cost {
    amount
    currency
  }
  direct
  scheduleId
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<AiConversationQuery, AiConversationQueryVariables>;
export const AiEntriesDocument = new TypedDocumentString(`
    query AiEntries($conversationId: ID!, $fromSeq: Int) {
  aiEntries(conversationId: $conversationId, fromSeq: $fromSeq)
}
    `) as unknown as TypedDocumentString<AiEntriesQuery, AiEntriesQueryVariables>;
export const CreateAiConversationDocument = new TypedDocumentString(`
    mutation CreateAiConversation($title: String!, $providerId: ID, $model: String) {
  createAiConversation(title: $title, providerId: $providerId, model: $model) {
    ...AiConversationFields
  }
}
    fragment AiConversationFields on AiConversation {
  id
  title
  providerId
  model
  entries
  runner
  runStatus
  inputTokens
  outputTokens
  cachedTokens
  cost {
    amount
    currency
  }
  direct
  scheduleId
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<CreateAiConversationMutation, CreateAiConversationMutationVariables>;
export const AppendAiEntriesDocument = new TypedDocumentString(`
    mutation AppendAiEntries($conversationId: ID!, $fromSeq: Int!, $entries: [String!]!) {
  appendAiEntries(
    conversationId: $conversationId
    fromSeq: $fromSeq
    entries: $entries
  ) {
    ...AiConversationFields
  }
}
    fragment AiConversationFields on AiConversation {
  id
  title
  providerId
  model
  entries
  runner
  runStatus
  inputTokens
  outputTokens
  cachedTokens
  cost {
    amount
    currency
  }
  direct
  scheduleId
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<AppendAiEntriesMutation, AppendAiEntriesMutationVariables>;
export const UpdateAiConversationDocument = new TypedDocumentString(`
    mutation UpdateAiConversation($id: ID!, $title: String, $providerId: ID, $model: String) {
  updateAiConversation(
    id: $id
    title: $title
    providerId: $providerId
    model: $model
  ) {
    ...AiConversationFields
  }
}
    fragment AiConversationFields on AiConversation {
  id
  title
  providerId
  model
  entries
  runner
  runStatus
  inputTokens
  outputTokens
  cachedTokens
  cost {
    amount
    currency
  }
  direct
  scheduleId
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<UpdateAiConversationMutation, UpdateAiConversationMutationVariables>;
export const DeleteAiConversationDocument = new TypedDocumentString(`
    mutation DeleteAiConversation($id: ID!) {
  deleteAiConversation(id: $id)
}
    `) as unknown as TypedDocumentString<DeleteAiConversationMutation, DeleteAiConversationMutationVariables>;
export const MarkAiConversationDirectDocument = new TypedDocumentString(`
    mutation MarkAiConversationDirect($id: ID!) {
  markAiConversationDirect(id: $id)
}
    `) as unknown as TypedDocumentString<MarkAiConversationDirectMutation, MarkAiConversationDirectMutationVariables>;
export const AiRunAvailableDocument = new TypedDocumentString(`
    query AiRunAvailable {
  aiRunAvailable
}
    `) as unknown as TypedDocumentString<AiRunAvailableQuery, AiRunAvailableQueryVariables>;
export const AiRunDocument = new TypedDocumentString(`
    query AiRun($conversationId: ID!) {
  aiRun(conversationId: $conversationId) {
    ...AiRunFields
  }
}
    fragment AiRunFields on AiRun {
  id
  conversationId
  status
  approval
  error
}`) as unknown as TypedDocumentString<AiRunQuery, AiRunQueryVariables>;
export const StartAiRunDocument = new TypedDocumentString(`
    mutation StartAiRun($conversationId: ID, $text: String!, $context: String, $providerId: ID!, $model: String, $images: [String!]) {
  startAiRun(
    conversationId: $conversationId
    text: $text
    context: $context
    providerId: $providerId
    model: $model
    images: $images
  ) {
    ...AiRunFields
  }
}
    fragment AiRunFields on AiRun {
  id
  conversationId
  status
  approval
  error
}`) as unknown as TypedDocumentString<StartAiRunMutation, StartAiRunMutationVariables>;
export const AnswerAiRunDocument = new TypedDocumentString(`
    mutation AnswerAiRun($id: ID!, $answer: String!) {
  answerAiRun(id: $id, answer: $answer)
}
    `) as unknown as TypedDocumentString<AnswerAiRunMutation, AnswerAiRunMutationVariables>;
export const StopAiRunDocument = new TypedDocumentString(`
    mutation StopAiRun($id: ID!) {
  stopAiRun(id: $id)
}
    `) as unknown as TypedDocumentString<StopAiRunMutation, StopAiRunMutationVariables>;
export const SetAiConversationRunnerDocument = new TypedDocumentString(`
    mutation SetAiConversationRunner($id: ID!, $runner: AiRunner!) {
  setAiConversationRunner(id: $id, runner: $runner)
}
    `) as unknown as TypedDocumentString<SetAiConversationRunnerMutation, SetAiConversationRunnerMutationVariables>;
export const NodesByIdsDocument = new TypedDocumentString(`
    query NodesByIds($ids: [ID!]!) {
  nodesByIds(ids: $ids) {
    id
    parentId
    name
    kind
    size
    mime
    path
    preview {
      kind
      thumbUrl
      largeUrl
    }
  }
}
    `) as unknown as TypedDocumentString<NodesByIdsQuery, NodesByIdsQueryVariables>;
export const NodesByPathsDocument = new TypedDocumentString(`
    query NodesByPaths($paths: [String!]!) {
  nodesByPaths(paths: $paths) {
    id
    parentId
    name
    kind
    size
    mime
    path
    preview {
      kind
      thumbUrl
      largeUrl
    }
  }
}
    `) as unknown as TypedDocumentString<NodesByPathsQuery, NodesByPathsQueryVariables>;
export const AiPromptDocument = new TypedDocumentString(`
    query AiPrompt {
  aiPrompt {
    content
    toolGuideEnabled
    toolGuide
  }
}
    `) as unknown as TypedDocumentString<AiPromptQuery, AiPromptQueryVariables>;
export const SetAiPromptDocument = new TypedDocumentString(`
    mutation SetAiPrompt($content: String!, $toolGuideEnabled: Boolean!) {
  setAiPrompt(content: $content, toolGuideEnabled: $toolGuideEnabled)
}
    `) as unknown as TypedDocumentString<SetAiPromptMutation, SetAiPromptMutationVariables>;
export const AiMemoryDocument = new TypedDocumentString(`
    query AiMemory($name: String) {
  aiMemory(name: $name)
}
    `) as unknown as TypedDocumentString<AiMemoryQuery, AiMemoryQueryVariables>;
export const SetAiMemoryDocument = new TypedDocumentString(`
    mutation SetAiMemory($name: String, $content: String!) {
  setAiMemory(name: $name, content: $content)
}
    `) as unknown as TypedDocumentString<SetAiMemoryMutation, SetAiMemoryMutationVariables>;
export const AiVisionSettingsDocument = new TypedDocumentString(`
    query AiVisionSettings {
  aiVisionSettings {
    ...AiVisionSettingsFields
  }
}
    fragment AiVisionStatsFields on AiVisionStats {
  recognized
  queued
  today
  failed
}
fragment AiVisionSettingsFields on AiVisionSettings {
  enabled
  providerId
  model
  dailyLimit
  estimate {
    amount
    currency
  }
  candidates {
    providerId
    providerName
    model
    name
    price {
      input
      output
      cacheRead
      currency
    }
  }
  paused
  stats {
    ...AiVisionStatsFields
  }
}`) as unknown as TypedDocumentString<AiVisionSettingsQuery, AiVisionSettingsQueryVariables>;
export const SetAiVisionSettingsDocument = new TypedDocumentString(`
    mutation SetAiVisionSettings($input: AiVisionSettingsInput!) {
  setAiVisionSettings(input: $input) {
    ...AiVisionSettingsFields
  }
}
    fragment AiVisionStatsFields on AiVisionStats {
  recognized
  queued
  today
  failed
}
fragment AiVisionSettingsFields on AiVisionSettings {
  enabled
  providerId
  model
  dailyLimit
  estimate {
    amount
    currency
  }
  candidates {
    providerId
    providerName
    model
    name
    price {
      input
      output
      cacheRead
      currency
    }
  }
  paused
  stats {
    ...AiVisionStatsFields
  }
}`) as unknown as TypedDocumentString<SetAiVisionSettingsMutation, SetAiVisionSettingsMutationVariables>;
export const AiVisionMineDocument = new TypedDocumentString(`
    query AiVisionMine {
  aiVisionMine {
    ...AiVisionMineFields
  }
}
    fragment AiVisionStatsFields on AiVisionStats {
  recognized
  queued
  today
  failed
}
fragment AiVisionMineFields on AiVisionMine {
  siteEnabled
  enabled
  stats {
    ...AiVisionStatsFields
  }
}`) as unknown as TypedDocumentString<AiVisionMineQuery, AiVisionMineQueryVariables>;
export const SetAiVisionMineDocument = new TypedDocumentString(`
    mutation SetAiVisionMine($enabled: Boolean!) {
  setAiVisionMine(enabled: $enabled) {
    ...AiVisionMineFields
  }
}
    fragment AiVisionStatsFields on AiVisionStats {
  recognized
  queued
  today
  failed
}
fragment AiVisionMineFields on AiVisionMine {
  siteEnabled
  enabled
  stats {
    ...AiVisionStatsFields
  }
}`) as unknown as TypedDocumentString<SetAiVisionMineMutation, SetAiVisionMineMutationVariables>;
export const AiSchedulesDocument = new TypedDocumentString(`
    query AiSchedules {
  aiSchedules {
    ...AiScheduleFields
  }
}
    fragment AiScheduleFields on AiSchedule {
  id
  title
  prompt
  providerId
  model
  rule {
    kind
    time
    weekdays
    day
  }
  tz
  enabled
  nextRunAt
  lastRunAt
  lastStatus
  lastError
  lastConversationId
  lastCost {
    amount
    currency
  }
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<AiSchedulesQuery, AiSchedulesQueryVariables>;
export const CreateAiScheduleDocument = new TypedDocumentString(`
    mutation CreateAiSchedule($input: AiScheduleInput!) {
  createAiSchedule(input: $input) {
    ...AiScheduleFields
  }
}
    fragment AiScheduleFields on AiSchedule {
  id
  title
  prompt
  providerId
  model
  rule {
    kind
    time
    weekdays
    day
  }
  tz
  enabled
  nextRunAt
  lastRunAt
  lastStatus
  lastError
  lastConversationId
  lastCost {
    amount
    currency
  }
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<CreateAiScheduleMutation, CreateAiScheduleMutationVariables>;
export const UpdateAiScheduleDocument = new TypedDocumentString(`
    mutation UpdateAiSchedule($id: ID!, $input: AiScheduleInput!) {
  updateAiSchedule(id: $id, input: $input) {
    ...AiScheduleFields
  }
}
    fragment AiScheduleFields on AiSchedule {
  id
  title
  prompt
  providerId
  model
  rule {
    kind
    time
    weekdays
    day
  }
  tz
  enabled
  nextRunAt
  lastRunAt
  lastStatus
  lastError
  lastConversationId
  lastCost {
    amount
    currency
  }
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<UpdateAiScheduleMutation, UpdateAiScheduleMutationVariables>;
export const SetAiScheduleEnabledDocument = new TypedDocumentString(`
    mutation SetAiScheduleEnabled($id: ID!, $enabled: Boolean!) {
  setAiScheduleEnabled(id: $id, enabled: $enabled) {
    ...AiScheduleFields
  }
}
    fragment AiScheduleFields on AiSchedule {
  id
  title
  prompt
  providerId
  model
  rule {
    kind
    time
    weekdays
    day
  }
  tz
  enabled
  nextRunAt
  lastRunAt
  lastStatus
  lastError
  lastConversationId
  lastCost {
    amount
    currency
  }
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<SetAiScheduleEnabledMutation, SetAiScheduleEnabledMutationVariables>;
export const DeleteAiScheduleDocument = new TypedDocumentString(`
    mutation DeleteAiSchedule($id: ID!) {
  deleteAiSchedule(id: $id)
}
    `) as unknown as TypedDocumentString<DeleteAiScheduleMutation, DeleteAiScheduleMutationVariables>;
export const RunAiScheduleNowDocument = new TypedDocumentString(`
    mutation RunAiScheduleNow($id: ID!) {
  runAiScheduleNow(id: $id) {
    ...AiScheduleFields
  }
}
    fragment AiScheduleFields on AiSchedule {
  id
  title
  prompt
  providerId
  model
  rule {
    kind
    time
    weekdays
    day
  }
  tz
  enabled
  nextRunAt
  lastRunAt
  lastStatus
  lastError
  lastConversationId
  lastCost {
    amount
    currency
  }
  createdAt
  updatedAt
}`) as unknown as TypedDocumentString<RunAiScheduleNowMutation, RunAiScheduleNowMutationVariables>;
export const RecognizedTextDocument = new TypedDocumentString(`
    query RecognizedText($nodeId: ID!) {
  recognizedText(nodeId: $nodeId)
}
    `) as unknown as TypedDocumentString<RecognizedTextQuery, RecognizedTextQueryVariables>;
export const LoginDocument = new TypedDocumentString(`
    mutation Login($username: String!, $password: String!) {
  login(username: $username, password: $password) {
    accessToken
    user {
      id
      username
      quotaBytes
      usedBytes
      isAdmin
    }
  }
}
    `) as unknown as TypedDocumentString<LoginMutation, LoginMutationVariables>;
export const RegisterDocument = new TypedDocumentString(`
    mutation Register($username: String!, $password: String!) {
  register(username: $username, password: $password) {
    accessToken
    user {
      id
      username
      quotaBytes
      usedBytes
      isAdmin
    }
  }
}
    `) as unknown as TypedDocumentString<RegisterMutation, RegisterMutationVariables>;
export const RefreshDocument = new TypedDocumentString(`
    mutation Refresh {
  refresh {
    accessToken
    user {
      id
      username
      quotaBytes
      usedBytes
      isAdmin
    }
  }
}
    `) as unknown as TypedDocumentString<RefreshMutation, RefreshMutationVariables>;
export const LogoutDocument = new TypedDocumentString(`
    mutation Logout {
  logout
}
    `) as unknown as TypedDocumentString<LogoutMutation, LogoutMutationVariables>;
export const MeDocument = new TypedDocumentString(`
    query Me {
  me {
    id
    username
    quotaBytes
    usedBytes
    isAdmin
    unreadNotifications
  }
}
    `) as unknown as TypedDocumentString<MeQuery, MeQueryVariables>;
export const ChangePasswordDocument = new TypedDocumentString(`
    mutation ChangePassword($oldPassword: String!, $newPassword: String!) {
  changePassword(oldPassword: $oldPassword, newPassword: $newPassword) {
    accessToken
    user {
      id
      username
      quotaBytes
      usedBytes
      isAdmin
    }
  }
}
    `) as unknown as TypedDocumentString<ChangePasswordMutation, ChangePasswordMutationVariables>;
export const ChatMessagesDocument = new TypedDocumentString(`
    query ChatMessages($limit: Int, $before: ID, $after: ID, $query: String) {
  chatMessages(limit: $limit, before: $before, after: $after, query: $query) {
    id
    body
    createdAt
    source
    node {
      id
      parentId
      name
      kind
      size
      preview {
        kind
        thumbUrl
      }
    }
  }
}
    `) as unknown as TypedDocumentString<ChatMessagesQuery, ChatMessagesQueryVariables>;
export const SendChatMessageDocument = new TypedDocumentString(`
    mutation SendChatMessage($body: String, $nodeId: ID) {
  sendChatMessage(body: $body, nodeId: $nodeId) {
    id
    body
    createdAt
    source
    node {
      id
      parentId
      name
      kind
      size
      preview {
        kind
        thumbUrl
      }
    }
  }
}
    `) as unknown as TypedDocumentString<SendChatMessageMutation, SendChatMessageMutationVariables>;
export const DeleteChatMessageDocument = new TypedDocumentString(`
    mutation DeleteChatMessage($id: ID!) {
  deleteChatMessage(id: $id)
}
    `) as unknown as TypedDocumentString<DeleteChatMessageMutation, DeleteChatMessageMutationVariables>;
export const EnsureChatFolderDocument = new TypedDocumentString(`
    mutation EnsureChatFolder {
  ensureChatFolder {
    id
    parentId
    name
  }
}
    `) as unknown as TypedDocumentString<EnsureChatFolderMutation, EnsureChatFolderMutationVariables>;
export const ChatFolderInfoDocument = new TypedDocumentString(`
    query ChatFolderInfo {
  chatFolder {
    id
    parentId
    name
  }
}
    `) as unknown as TypedDocumentString<ChatFolderInfoQuery, ChatFolderInfoQueryVariables>;
export const ClipsDocument = new TypedDocumentString(`
    query Clips($unreadOnly: Boolean, $site: String, $cursor: String) {
  clips(unreadOnly: $unreadOnly, site: $site, cursor: $cursor) {
    items {
      ...ClipFields
    }
    nextCursor
  }
}
    fragment ClipFields on Clip {
  id
  url
  title
  site
  byline
  excerpt
  publishedAt
  node {
    id
    parentId
    name
    kind
  }
  assets {
    id
    name
  }
  words
  images
  readAt
  createdAt
}`) as unknown as TypedDocumentString<ClipsQuery, ClipsQueryVariables>;
export const ClipSitesDocument = new TypedDocumentString(`
    query ClipSites {
  clipSites {
    site
    total
  }
}
    `) as unknown as TypedDocumentString<ClipSitesQuery, ClipSitesQueryVariables>;
export const ClipDocument = new TypedDocumentString(`
    query Clip($id: ID!) {
  clip(id: $id) {
    ...ClipFields
  }
}
    fragment ClipFields on Clip {
  id
  url
  title
  site
  byline
  excerpt
  publishedAt
  node {
    id
    parentId
    name
    kind
  }
  assets {
    id
    name
  }
  words
  images
  readAt
  createdAt
}`) as unknown as TypedDocumentString<ClipQuery, ClipQueryVariables>;
export const NodeClipDocument = new TypedDocumentString(`
    query NodeClip($nodeId: ID!) {
  nodeClip(nodeId: $nodeId) {
    ...ClipFields
  }
}
    fragment ClipFields on Clip {
  id
  url
  title
  site
  byline
  excerpt
  publishedAt
  node {
    id
    parentId
    name
    kind
  }
  assets {
    id
    name
  }
  words
  images
  readAt
  createdAt
}`) as unknown as TypedDocumentString<NodeClipQuery, NodeClipQueryVariables>;
export const ClipPrefsDocument = new TypedDocumentString(`
    query ClipPrefs {
  clipPrefs {
    folder
    byMonth
  }
}
    `) as unknown as TypedDocumentString<ClipPrefsQuery, ClipPrefsQueryVariables>;
export const ClipUrlDocument = new TypedDocumentString(`
    mutation ClipUrl($url: String!, $html: String, $force: Boolean) {
  clipUrl(url: $url, html: $html, force: $force) {
    job {
      ...JobFields
    }
    existing {
      ...ClipFields
    }
  }
}
    fragment ClipFields on Clip {
  id
  url
  title
  site
  byline
  excerpt
  publishedAt
  node {
    id
    parentId
    name
    kind
  }
  assets {
    id
    name
  }
  words
  images
  readAt
  createdAt
}
fragment JobFields on Job {
  id
  kind
  status
  title
  url
  parentId
  bytesDone
  bytesTotal
  filesDone
  filesTotal
  filesSkipped
  errorCode
  errorMessage
  attempts
  source
  createdAt
  startedAt
  finishedAt
  result {
    id
    name
    kind
    parentId
  }
}`) as unknown as TypedDocumentString<ClipUrlMutation, ClipUrlMutationVariables>;
export const MarkClipReadDocument = new TypedDocumentString(`
    mutation MarkClipRead($id: ID!, $read: Boolean) {
  markClipRead(id: $id, read: $read) {
    ...ClipFields
  }
}
    fragment ClipFields on Clip {
  id
  url
  title
  site
  byline
  excerpt
  publishedAt
  node {
    id
    parentId
    name
    kind
  }
  assets {
    id
    name
  }
  words
  images
  readAt
  createdAt
}`) as unknown as TypedDocumentString<MarkClipReadMutation, MarkClipReadMutationVariables>;
export const SetClipPrefsDocument = new TypedDocumentString(`
    mutation SetClipPrefs($input: ClipPrefsInput!) {
  setClipPrefs(input: $input) {
    folder
    byMonth
  }
}
    `) as unknown as TypedDocumentString<SetClipPrefsMutation, SetClipPrefsMutationVariables>;
export const MyFileRequestsDocument = new TypedDocumentString(`
    query MyFileRequests {
  myFileRequests {
    ...FileRequestFields
  }
}
    fragment FileRequestFields on FileRequest {
  id
  token
  title
  note
  hasPassword
  requireName
  groupByUploader
  maxFileSize
  maxTotalBytes
  maxFiles
  expiresAt
  createdAt
  fileCount
  totalBytes
  uploaderCount
  newCount
  lastUploadAt
  folder {
    id
    name
    parentId
  }
}`) as unknown as TypedDocumentString<MyFileRequestsQuery, MyFileRequestsQueryVariables>;
export const CreateFileRequestDocument = new TypedDocumentString(`
    mutation CreateFileRequest($folderId: ID!, $input: FileRequestInput!, $password: String) {
  createFileRequest(folderId: $folderId, input: $input, password: $password) {
    ...FileRequestFields
  }
}
    fragment FileRequestFields on FileRequest {
  id
  token
  title
  note
  hasPassword
  requireName
  groupByUploader
  maxFileSize
  maxTotalBytes
  maxFiles
  expiresAt
  createdAt
  fileCount
  totalBytes
  uploaderCount
  newCount
  lastUploadAt
  folder {
    id
    name
    parentId
  }
}`) as unknown as TypedDocumentString<CreateFileRequestMutation, CreateFileRequestMutationVariables>;
export const UpdateFileRequestDocument = new TypedDocumentString(`
    mutation UpdateFileRequest($id: ID!, $input: FileRequestInput!) {
  updateFileRequest(id: $id, input: $input) {
    ...FileRequestFields
  }
}
    fragment FileRequestFields on FileRequest {
  id
  token
  title
  note
  hasPassword
  requireName
  groupByUploader
  maxFileSize
  maxTotalBytes
  maxFiles
  expiresAt
  createdAt
  fileCount
  totalBytes
  uploaderCount
  newCount
  lastUploadAt
  folder {
    id
    name
    parentId
  }
}`) as unknown as TypedDocumentString<UpdateFileRequestMutation, UpdateFileRequestMutationVariables>;
export const RevokeFileRequestDocument = new TypedDocumentString(`
    mutation RevokeFileRequest($id: ID!) {
  revokeFileRequest(id: $id)
}
    `) as unknown as TypedDocumentString<RevokeFileRequestMutation, RevokeFileRequestMutationVariables>;
export const MarkFileRequestSeenDocument = new TypedDocumentString(`
    mutation MarkFileRequestSeen($id: ID!) {
  markFileRequestSeen(id: $id)
}
    `) as unknown as TypedDocumentString<MarkFileRequestSeenMutation, MarkFileRequestSeenMutationVariables>;
export const FileRequestUploadsDocument = new TypedDocumentString(`
    query FileRequestUploads($id: ID!, $cursor: String) {
  fileRequestUploads(id: $id, cursor: $cursor) {
    items {
      id
      fileName
      size
      uploaderName
      ip
      userAgent
      createdAt
      node {
        id
        parentId
        name
      }
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<FileRequestUploadsQuery, FileRequestUploadsQueryVariables>;
export const FileRequestInfoDocument = new TypedDocumentString(`
    query FileRequestInfo($token: String!) {
  fileRequestInfo(token: $token) {
    title
    note
    needPassword
    needName
    maxFileSize
    expiresAt
    closed
  }
}
    `) as unknown as TypedDocumentString<FileRequestInfoQuery, FileRequestInfoQueryVariables>;
export const OpenFileRequestDocument = new TypedDocumentString(`
    mutation OpenFileRequest($token: String!, $password: String, $uploaderName: String) {
  openFileRequest(token: $token, password: $password, uploaderName: $uploaderName) {
    accessToken
  }
}
    `) as unknown as TypedDocumentString<OpenFileRequestMutation, OpenFileRequestMutationVariables>;
export const CollectInitUploadDocument = new TypedDocumentString(`
    mutation CollectInitUpload($name: String!, $size: Int64!) {
  collectInitUpload(name: $name, size: $size) {
    ...CollectSessionFields
  }
}
    fragment CollectSessionFields on UploadSession {
  id
  partSize
  partUrls {
    partNumber
    url
  }
  uploadedParts
  expiresAt
  status
}`) as unknown as TypedDocumentString<CollectInitUploadMutation, CollectInitUploadMutationVariables>;
export const CollectUploadSessionDocument = new TypedDocumentString(`
    query CollectUploadSession($id: ID!) {
  collectUploadSession(id: $id) {
    ...CollectSessionFields
  }
}
    fragment CollectSessionFields on UploadSession {
  id
  partSize
  partUrls {
    partNumber
    url
  }
  uploadedParts
  expiresAt
  status
}`) as unknown as TypedDocumentString<CollectUploadSessionQuery, CollectUploadSessionQueryVariables>;
export const CollectCompleteUploadDocument = new TypedDocumentString(`
    mutation CollectCompleteUpload($sessionId: ID!, $etags: [PartEtag!]!) {
  collectCompleteUpload(sessionId: $sessionId, etags: $etags) {
    name
    size
    createdAt
  }
}
    `) as unknown as TypedDocumentString<CollectCompleteUploadMutation, CollectCompleteUploadMutationVariables>;
export const CollectAbortUploadDocument = new TypedDocumentString(`
    mutation CollectAbortUpload($sessionId: ID!) {
  collectAbortUpload(sessionId: $sessionId)
}
    `) as unknown as TypedDocumentString<CollectAbortUploadMutation, CollectAbortUploadMutationVariables>;
export const CollectMyUploadsDocument = new TypedDocumentString(`
    query CollectMyUploads {
  collectMyUploads {
    name
    size
    createdAt
  }
}
    `) as unknown as TypedDocumentString<CollectMyUploadsQuery, CollectMyUploadsQueryVariables>;
export const NodeDescriptionDocument = new TypedDocumentString(`
    query NodeDescription($id: ID!) {
  node(id: $id) {
    id
    description {
      ...NodeDescriptionFields
    }
  }
}
    fragment NodeDescriptionFields on NodeDescription {
  text
  source
  aiModel
  updatedAt
}`) as unknown as TypedDocumentString<NodeDescriptionQuery, NodeDescriptionQueryVariables>;
export const SetNodeDescriptionDocument = new TypedDocumentString(`
    mutation SetNodeDescription($nodeId: ID!, $text: String!, $aiModel: String, $expectedUpdatedAt: Time) {
  setNodeDescription(
    nodeId: $nodeId
    text: $text
    aiModel: $aiModel
    expectedUpdatedAt: $expectedUpdatedAt
  ) {
    id
    description {
      ...NodeDescriptionFields
    }
  }
}
    fragment NodeDescriptionFields on NodeDescription {
  text
  source
  aiModel
  updatedAt
}`) as unknown as TypedDocumentString<SetNodeDescriptionMutation, SetNodeDescriptionMutationVariables>;
export const ClearNodeDescriptionDocument = new TypedDocumentString(`
    mutation ClearNodeDescription($nodeId: ID!) {
  clearNodeDescription(nodeId: $nodeId) {
    id
    description {
      ...NodeDescriptionFields
    }
  }
}
    fragment NodeDescriptionFields on NodeDescription {
  text
  source
  aiModel
  updatedAt
}`) as unknown as TypedDocumentString<ClearNodeDescriptionMutation, ClearNodeDescriptionMutationVariables>;
export const GenerateNodeDescriptionDocument = new TypedDocumentString(`
    mutation GenerateNodeDescription($nodeId: ID!, $providerId: ID!, $model: String!) {
  generateNodeDescription(nodeId: $nodeId, providerId: $providerId, model: $model) {
    text
    providerId
    model
    basis
    inputTokens
    outputTokens
    cost {
      amount
      currency
    }
  }
}
    `) as unknown as TypedDocumentString<GenerateNodeDescriptionMutation, GenerateNodeDescriptionMutationVariables>;
export const DeskNoteFilesDocument = new TypedDocumentString(`
    query DeskNoteFiles($parentId: ID, $cursor: String) {
  children(parentId: $parentId, cursor: $cursor, order: UPDATED_AT, desc: true) {
    items {
      id
      parentId
      name
      kind
      size
      sha256
      updatedAt
      preview {
        kind
        thumbUrl
      }
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<DeskNoteFilesQuery, DeskNoteFilesQueryVariables>;
export const DeskNoteFolderDocument = new TypedDocumentString(`
    query DeskNoteFolder($path: String!) {
  nodesByPaths(paths: [$path]) {
    id
    kind
    path
  }
}
    `) as unknown as TypedDocumentString<DeskNoteFolderQuery, DeskNoteFolderQueryVariables>;
export const DeskNoteNodePathDocument = new TypedDocumentString(`
    query DeskNoteNodePath($id: ID!) {
  node(id: $id) {
    id
    parentId
    path
  }
}
    `) as unknown as TypedDocumentString<DeskNoteNodePathQuery, DeskNoteNodePathQueryVariables>;
export const FeedsDocument = new TypedDocumentString(`
    query Feeds {
  feeds {
    ...FeedFields
  }
}
    fragment FeedFields on Feed {
  id
  kind
  url
  title
  siteUrl
  folder {
    id
    parentId
    name
  }
  folderPath
  mode
  includeWords
  excludeWords
  assetPattern
  prerelease
  keepLast
  intervalMinutes
  enabled
  lastCheckedAt
  lastOkAt
  lastError
  failCount
  nextCheckAt
  createdAt
  itemCount
  newCount
  latestAt
}`) as unknown as TypedDocumentString<FeedsQuery, FeedsQueryVariables>;
export const FeedDocument = new TypedDocumentString(`
    query Feed($id: ID!) {
  feed(id: $id) {
    ...FeedFields
  }
}
    fragment FeedFields on Feed {
  id
  kind
  url
  title
  siteUrl
  folder {
    id
    parentId
    name
  }
  folderPath
  mode
  includeWords
  excludeWords
  assetPattern
  prerelease
  keepLast
  intervalMinutes
  enabled
  lastCheckedAt
  lastOkAt
  lastError
  failCount
  nextCheckAt
  createdAt
  itemCount
  newCount
  latestAt
}`) as unknown as TypedDocumentString<FeedQuery, FeedQueryVariables>;
export const FeedItemsDocument = new TypedDocumentString(`
    query FeedItems($feedId: ID!, $cursor: String) {
  feedItems(feedId: $feedId, cursor: $cursor) {
    items {
      ...FeedItemFields
    }
    nextCursor
  }
}
    fragment FeedItemFields on FeedItem {
  id
  title
  url
  enclosureUrl
  enclosureType
  enclosureSize
  publishedAt
  state
  error
  node {
    id
    parentId
    name
    kind
  }
  jobId
  createdAt
}`) as unknown as TypedDocumentString<FeedItemsQuery, FeedItemsQueryVariables>;
export const PreviewFeedDocument = new TypedDocumentString(`
    query PreviewFeed($url: String!, $assetPattern: String, $prerelease: Boolean) {
  previewFeed(url: $url, assetPattern: $assetPattern, prerelease: $prerelease) {
    kind
    url
    title
    siteUrl
    podcast
    suggestedMode
    items {
      title
      url
      enclosureUrl
      enclosureSize
      publishedAt
    }
  }
}
    `) as unknown as TypedDocumentString<PreviewFeedQuery, PreviewFeedQueryVariables>;
export const ExportOpmlDocument = new TypedDocumentString(`
    query ExportOpml {
  exportOpml
}
    `) as unknown as TypedDocumentString<ExportOpmlQuery, ExportOpmlQueryVariables>;
export const CreateFeedDocument = new TypedDocumentString(`
    mutation CreateFeed($input: FeedInput!) {
  createFeed(input: $input) {
    ...FeedFields
  }
}
    fragment FeedFields on Feed {
  id
  kind
  url
  title
  siteUrl
  folder {
    id
    parentId
    name
  }
  folderPath
  mode
  includeWords
  excludeWords
  assetPattern
  prerelease
  keepLast
  intervalMinutes
  enabled
  lastCheckedAt
  lastOkAt
  lastError
  failCount
  nextCheckAt
  createdAt
  itemCount
  newCount
  latestAt
}`) as unknown as TypedDocumentString<CreateFeedMutation, CreateFeedMutationVariables>;
export const UpdateFeedDocument = new TypedDocumentString(`
    mutation UpdateFeed($id: ID!, $input: FeedInput!) {
  updateFeed(id: $id, input: $input) {
    ...FeedFields
  }
}
    fragment FeedFields on Feed {
  id
  kind
  url
  title
  siteUrl
  folder {
    id
    parentId
    name
  }
  folderPath
  mode
  includeWords
  excludeWords
  assetPattern
  prerelease
  keepLast
  intervalMinutes
  enabled
  lastCheckedAt
  lastOkAt
  lastError
  failCount
  nextCheckAt
  createdAt
  itemCount
  newCount
  latestAt
}`) as unknown as TypedDocumentString<UpdateFeedMutation, UpdateFeedMutationVariables>;
export const DeleteFeedDocument = new TypedDocumentString(`
    mutation DeleteFeed($id: ID!) {
  deleteFeed(id: $id)
}
    `) as unknown as TypedDocumentString<DeleteFeedMutation, DeleteFeedMutationVariables>;
export const RefreshFeedDocument = new TypedDocumentString(`
    mutation RefreshFeed($id: ID!) {
  refreshFeed(id: $id) {
    ...FeedFields
  }
}
    fragment FeedFields on Feed {
  id
  kind
  url
  title
  siteUrl
  folder {
    id
    parentId
    name
  }
  folderPath
  mode
  includeWords
  excludeWords
  assetPattern
  prerelease
  keepLast
  intervalMinutes
  enabled
  lastCheckedAt
  lastOkAt
  lastError
  failCount
  nextCheckAt
  createdAt
  itemCount
  newCount
  latestAt
}`) as unknown as TypedDocumentString<RefreshFeedMutation, RefreshFeedMutationVariables>;
export const FetchFeedItemDocument = new TypedDocumentString(`
    mutation FetchFeedItem($itemId: ID!, $mode: FeedMode!) {
  fetchFeedItem(itemId: $itemId, mode: $mode) {
    ...FeedItemFields
  }
}
    fragment FeedItemFields on FeedItem {
  id
  title
  url
  enclosureUrl
  enclosureType
  enclosureSize
  publishedAt
  state
  error
  node {
    id
    parentId
    name
    kind
  }
  jobId
  createdAt
}`) as unknown as TypedDocumentString<FetchFeedItemMutation, FetchFeedItemMutationVariables>;
export const ImportOpmlDocument = new TypedDocumentString(`
    mutation ImportOpml($opml: String!) {
  importOpml(opml: $opml) {
    added
    existed
    failed {
      url
      reason
    }
  }
}
    `) as unknown as TypedDocumentString<ImportOpmlMutation, ImportOpmlMutationVariables>;
export const MyJobsDocument = new TypedDocumentString(`
    query MyJobs($active: Boolean, $cursor: String) {
  myJobs(active: $active, cursor: $cursor) {
    items {
      ...JobFields
    }
    nextCursor
  }
}
    fragment JobFields on Job {
  id
  kind
  status
  title
  url
  parentId
  bytesDone
  bytesTotal
  filesDone
  filesTotal
  filesSkipped
  errorCode
  errorMessage
  attempts
  source
  createdAt
  startedAt
  finishedAt
  result {
    id
    name
    kind
    parentId
  }
}`) as unknown as TypedDocumentString<MyJobsQuery, MyJobsQueryVariables>;
export const JobDocument = new TypedDocumentString(`
    query Job($id: ID!) {
  job(id: $id) {
    ...JobFields
  }
}
    fragment JobFields on Job {
  id
  kind
  status
  title
  url
  parentId
  bytesDone
  bytesTotal
  filesDone
  filesTotal
  filesSkipped
  errorCode
  errorMessage
  attempts
  source
  createdAt
  startedAt
  finishedAt
  result {
    id
    name
    kind
    parentId
  }
}`) as unknown as TypedDocumentString<JobQuery, JobQueryVariables>;
export const FetchEnabledDocument = new TypedDocumentString(`
    query FetchEnabled {
  fetchEnabled
}
    `) as unknown as TypedDocumentString<FetchEnabledQuery, FetchEnabledQueryVariables>;
export const FetchUrlsDocument = new TypedDocumentString(`
    mutation FetchUrls($urls: [String!]!, $parentId: ID) {
  fetchUrls(urls: $urls, parentId: $parentId) {
    ...JobFields
  }
}
    fragment JobFields on Job {
  id
  kind
  status
  title
  url
  parentId
  bytesDone
  bytesTotal
  filesDone
  filesTotal
  filesSkipped
  errorCode
  errorMessage
  attempts
  source
  createdAt
  startedAt
  finishedAt
  result {
    id
    name
    kind
    parentId
  }
}`) as unknown as TypedDocumentString<FetchUrlsMutation, FetchUrlsMutationVariables>;
export const CancelJobDocument = new TypedDocumentString(`
    mutation CancelJob($id: ID!) {
  cancelJob(id: $id) {
    ...JobFields
  }
}
    fragment JobFields on Job {
  id
  kind
  status
  title
  url
  parentId
  bytesDone
  bytesTotal
  filesDone
  filesTotal
  filesSkipped
  errorCode
  errorMessage
  attempts
  source
  createdAt
  startedAt
  finishedAt
  result {
    id
    name
    kind
    parentId
  }
}`) as unknown as TypedDocumentString<CancelJobMutation, CancelJobMutationVariables>;
export const RetryJobDocument = new TypedDocumentString(`
    mutation RetryJob($id: ID!) {
  retryJob(id: $id) {
    ...JobFields
  }
}
    fragment JobFields on Job {
  id
  kind
  status
  title
  url
  parentId
  bytesDone
  bytesTotal
  filesDone
  filesTotal
  filesSkipped
  errorCode
  errorMessage
  attempts
  source
  createdAt
  startedAt
  finishedAt
  result {
    id
    name
    kind
    parentId
  }
}`) as unknown as TypedDocumentString<RetryJobMutation, RetryJobMutationVariables>;
export const ClearFinishedJobsDocument = new TypedDocumentString(`
    mutation ClearFinishedJobs {
  clearFinishedJobs
}
    `) as unknown as TypedDocumentString<ClearFinishedJobsMutation, ClearFinishedJobsMutationVariables>;
export const LinksEnabledDocument = new TypedDocumentString(`
    query LinksEnabled {
  linksEnabled
}
    `) as unknown as TypedDocumentString<LinksEnabledQuery, LinksEnabledQueryVariables>;
export const MyLinksDocument = new TypedDocumentString(`
    query MyLinks($cursor: String) {
  myLinks(cursor: $cursor) {
    items {
      ...DirectLinkFields
    }
    nextCursor
    total
  }
}
    fragment LinkUsageFields on LinkUsage {
  hits
  bytes
  blocked
}
fragment DirectLinkFields on DirectLink {
  id
  token
  path
  url
  nodeId
  name
  mime
  size
  status
  pauseReason
  source
  createdAt
  expiresAt
  refererHosts
  allowNoReferer
  dailyBytesCap
  autoPause
  hasGps
  hitsTotal
  bytesTotal
  lastHitAt
  today {
    ...LinkUsageFields
  }
  last30Days {
    ...LinkUsageFields
  }
}`) as unknown as TypedDocumentString<MyLinksQuery, MyLinksQueryVariables>;
export const LinkDocument = new TypedDocumentString(`
    query Link($id: ID!) {
  link(id: $id) {
    ...DirectLinkFields
  }
}
    fragment LinkUsageFields on LinkUsage {
  hits
  bytes
  blocked
}
fragment DirectLinkFields on DirectLink {
  id
  token
  path
  url
  nodeId
  name
  mime
  size
  status
  pauseReason
  source
  createdAt
  expiresAt
  refererHosts
  allowNoReferer
  dailyBytesCap
  autoPause
  hasGps
  hitsTotal
  bytesTotal
  lastHitAt
  today {
    ...LinkUsageFields
  }
  last30Days {
    ...LinkUsageFields
  }
}`) as unknown as TypedDocumentString<LinkQuery, LinkQueryVariables>;
export const LinkStatsDocument = new TypedDocumentString(`
    query LinkStats($id: ID!, $hours: Int) {
  linkStats(id: $id, hours: $hours) {
    hour
    hits
    bytes
    blocked
    ips
  }
}
    `) as unknown as TypedDocumentString<LinkStatsQuery, LinkStatsQueryVariables>;
export const LinkReferersDocument = new TypedDocumentString(`
    query LinkReferers($id: ID!, $days: Int) {
  linkReferers(id: $id, days: $days) {
    host
    hits
    bytes
  }
}
    `) as unknown as TypedDocumentString<LinkReferersQuery, LinkReferersQueryVariables>;
export const LinkHitsDocument = new TypedDocumentString(`
    query LinkHits($id: ID!, $cursor: String) {
  linkHits(id: $id, cursor: $cursor) {
    items {
      at
      ip
      userAgent
      referer
      status
      bytes
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<LinkHitsQuery, LinkHitsQueryVariables>;
export const LinkPrefsDocument = new TypedDocumentString(`
    query LinkPrefs {
  linkPrefs {
    ...LinkPrefsFields
  }
}
    fragment LinkPrefsFields on LinkPrefs {
  refererHosts
  allowNoReferer
  imageFolder
  stripGps
  dailyBytesCapDefault
  monthlyBytesCap
  monthlyBytesUsed
}`) as unknown as TypedDocumentString<LinkPrefsQuery, LinkPrefsQueryVariables>;
export const CreateLinksDocument = new TypedDocumentString(`
    mutation CreateLinks($nodeIds: [ID!]!) {
  createLinks(nodeIds: $nodeIds) {
    ...DirectLinkFields
  }
}
    fragment LinkUsageFields on LinkUsage {
  hits
  bytes
  blocked
}
fragment DirectLinkFields on DirectLink {
  id
  token
  path
  url
  nodeId
  name
  mime
  size
  status
  pauseReason
  source
  createdAt
  expiresAt
  refererHosts
  allowNoReferer
  dailyBytesCap
  autoPause
  hasGps
  hitsTotal
  bytesTotal
  lastHitAt
  today {
    ...LinkUsageFields
  }
  last30Days {
    ...LinkUsageFields
  }
}`) as unknown as TypedDocumentString<CreateLinksMutation, CreateLinksMutationVariables>;
export const UpdateLinkDocument = new TypedDocumentString(`
    mutation UpdateLink($id: ID!, $input: DirectLinkInput!) {
  updateLink(id: $id, input: $input) {
    ...DirectLinkFields
  }
}
    fragment LinkUsageFields on LinkUsage {
  hits
  bytes
  blocked
}
fragment DirectLinkFields on DirectLink {
  id
  token
  path
  url
  nodeId
  name
  mime
  size
  status
  pauseReason
  source
  createdAt
  expiresAt
  refererHosts
  allowNoReferer
  dailyBytesCap
  autoPause
  hasGps
  hitsTotal
  bytesTotal
  lastHitAt
  today {
    ...LinkUsageFields
  }
  last30Days {
    ...LinkUsageFields
  }
}`) as unknown as TypedDocumentString<UpdateLinkMutation, UpdateLinkMutationVariables>;
export const PauseLinkDocument = new TypedDocumentString(`
    mutation PauseLink($id: ID!, $paused: Boolean!) {
  pauseLink(id: $id, paused: $paused) {
    ...DirectLinkFields
  }
}
    fragment LinkUsageFields on LinkUsage {
  hits
  bytes
  blocked
}
fragment DirectLinkFields on DirectLink {
  id
  token
  path
  url
  nodeId
  name
  mime
  size
  status
  pauseReason
  source
  createdAt
  expiresAt
  refererHosts
  allowNoReferer
  dailyBytesCap
  autoPause
  hasGps
  hitsTotal
  bytesTotal
  lastHitAt
  today {
    ...LinkUsageFields
  }
  last30Days {
    ...LinkUsageFields
  }
}`) as unknown as TypedDocumentString<PauseLinkMutation, PauseLinkMutationVariables>;
export const RevokeLinkDocument = new TypedDocumentString(`
    mutation RevokeLink($id: ID!) {
  revokeLink(id: $id)
}
    `) as unknown as TypedDocumentString<RevokeLinkMutation, RevokeLinkMutationVariables>;
export const SetLinkPrefsDocument = new TypedDocumentString(`
    mutation SetLinkPrefs($input: LinkPrefsInput!) {
  setLinkPrefs(input: $input) {
    ...LinkPrefsFields
  }
}
    fragment LinkPrefsFields on LinkPrefs {
  refererHosts
  allowNoReferer
  imageFolder
  stripGps
  dailyBytesCapDefault
  monthlyBytesCap
  monthlyBytesUsed
}`) as unknown as TypedDocumentString<SetLinkPrefsMutation, SetLinkPrefsMutationVariables>;
export const AdminLinkStatsDocument = new TypedDocumentString(`
    query AdminLinkStats {
  adminLinkStats {
    monthHits
    monthBytes
    monthlyBytesCap
    top {
      id
      owner
      name
      path
      status
      monthHits
      monthBytes
    }
  }
}
    `) as unknown as TypedDocumentString<AdminLinkStatsQuery, AdminLinkStatsQueryVariables>;
export const AdminPauseLinkDocument = new TypedDocumentString(`
    mutation AdminPauseLink($id: ID!, $paused: Boolean!) {
  adminPauseLink(id: $id, paused: $paused)
}
    `) as unknown as TypedDocumentString<AdminPauseLinkMutation, AdminPauseLinkMutationVariables>;
export const AdminRevokeLinkDocument = new TypedDocumentString(`
    mutation AdminRevokeLink($id: ID!) {
  adminRevokeLink(id: $id)
}
    `) as unknown as TypedDocumentString<AdminRevokeLinkMutation, AdminRevokeLinkMutationVariables>;
export const NodeThumbDocument = new TypedDocumentString(`
    query NodeThumb($id: ID!) {
  node(id: $id) {
    id
    preview {
      kind
      thumbUrl
    }
  }
}
    `) as unknown as TypedDocumentString<NodeThumbQuery, NodeThumbQueryVariables>;
export const McpapiKeysDocument = new TypedDocumentString(`
    query MCPAPIKeys {
  mcpAPIKeys {
    id
    name
    scopes
    createdAt
    lastUsedAt
  }
}
    `) as unknown as TypedDocumentString<McpapiKeysQuery, McpapiKeysQueryVariables>;
export const CreateMcpapiKeyDocument = new TypedDocumentString(`
    mutation CreateMCPAPIKey($name: String!, $scopes: [String!]!) {
  createMCPAPIKey(name: $name, scopes: $scopes) {
    token
    credential {
      id
      name
      scopes
      createdAt
      lastUsedAt
    }
  }
}
    `) as unknown as TypedDocumentString<CreateMcpapiKeyMutation, CreateMcpapiKeyMutationVariables>;
export const RevokeMcpapiKeyDocument = new TypedDocumentString(`
    mutation RevokeMCPAPIKey($id: ID!) {
  revokeMCPAPIKey(id: $id)
}
    `) as unknown as TypedDocumentString<RevokeMcpapiKeyMutation, RevokeMcpapiKeyMutationVariables>;
export const OAuthGrantsDocument = new TypedDocumentString(`
    query OAuthGrants {
  oauthGrants {
    id
    clientId
    clientName
    scopes
    createdAt
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<OAuthGrantsQuery, OAuthGrantsQueryVariables>;
export const RevokeOAuthGrantDocument = new TypedDocumentString(`
    mutation RevokeOAuthGrant($id: ID!) {
  revokeOAuthGrant(id: $id)
}
    `) as unknown as TypedDocumentString<RevokeOAuthGrantMutation, RevokeOAuthGrantMutationVariables>;
export const OAuthAuthorizationRequestDocument = new TypedDocumentString(`
    query OAuthAuthorizationRequest($input: OAuthAuthorizationInput!) {
  oauthAuthorizationRequest(input: $input) {
    clientName
    scopes
  }
}
    `) as unknown as TypedDocumentString<OAuthAuthorizationRequestQuery, OAuthAuthorizationRequestQueryVariables>;
export const DecideOAuthAuthorizationDocument = new TypedDocumentString(`
    mutation DecideOAuthAuthorization($input: OAuthAuthorizationInput!, $approved: Boolean!) {
  decideOAuthAuthorization(input: $input, approved: $approved) {
    redirectUrl
  }
}
    `) as unknown as TypedDocumentString<DecideOAuthAuthorizationMutation, DecideOAuthAuthorizationMutationVariables>;
export const McpAccessRootsDocument = new TypedDocumentString(`
    query McpAccessRoots {
  mcpAccessRoots {
    credentialId
    credentialType
    rootId
    rootName
  }
}
    `) as unknown as TypedDocumentString<McpAccessRootsQuery, McpAccessRootsQueryVariables>;
export const SetMcpAccessRootDocument = new TypedDocumentString(`
    mutation SetMcpAccessRoot($credentialId: ID!, $credentialType: String!, $rootPath: String) {
  setMCPAccessRoot(
    credentialId: $credentialId
    credentialType: $credentialType
    rootPath: $rootPath
  )
}
    `) as unknown as TypedDocumentString<SetMcpAccessRootMutation, SetMcpAccessRootMutationVariables>;
export const McpAuditDocument = new TypedDocumentString(`
    query McpAudit($beforeId: Int64, $limit: Int) {
  mcpAudit(beforeId: $beforeId, limit: $limit) {
    id
    credentialId
    credentialType
    endpoint
    tool
    status
    errorCode
    createdAt
  }
}
    `) as unknown as TypedDocumentString<McpAuditQuery, McpAuditQueryVariables>;
export const PlaylistDocument = new TypedDocumentString(`
    query Playlist($nodeId: ID!) {
  playlist(nodeId: $nodeId) {
    id
    parentId
    name
    kind
    size
    preview {
      kind
    }
  }
}
    `) as unknown as TypedDocumentString<PlaylistQuery, PlaylistQueryVariables>;
export const RecentPlaysDocument = new TypedDocumentString(`
    query RecentPlays($limit: Int) {
  recentPlays(limit: $limit) {
    node {
      id
      parentId
      name
      kind
      preview {
        kind
        thumbUrl
      }
    }
    progress {
      ...PlayProgressFields
    }
  }
}
    fragment PlayProgressFields on PlayProgress {
  position
  duration
  finished
  updatedAt
}`) as unknown as TypedDocumentString<RecentPlaysQuery, RecentPlaysQueryVariables>;
export const SaveProgressDocument = new TypedDocumentString(`
    mutation SaveProgress($nodeId: ID!, $position: Float!, $duration: Float!) {
  saveProgress(nodeId: $nodeId, position: $position, duration: $duration) {
    ...PlayProgressFields
  }
}
    fragment PlayProgressFields on PlayProgress {
  position
  duration
  finished
  updatedAt
}`) as unknown as TypedDocumentString<SaveProgressMutation, SaveProgressMutationVariables>;
export const ClearProgressDocument = new TypedDocumentString(`
    mutation ClearProgress($nodeId: ID!) {
  clearProgress(nodeId: $nodeId)
}
    `) as unknown as TypedDocumentString<ClearProgressMutation, ClearProgressMutationVariables>;
export const ChildrenDocument = new TypedDocumentString(`
    query Children($parentId: ID, $cursor: String, $order: NodeOrder, $desc: Boolean) {
  children(parentId: $parentId, cursor: $cursor, order: $order, desc: $desc) {
    items {
      id
      parentId
      name
      kind
      size
      subtreeBytes
      subtreeCount
      statsStale
      updatedAt
      starred
      preview {
        kind
        thumbUrl
      }
    }
    nextCursor
    total
  }
}
    `) as unknown as TypedDocumentString<ChildrenQuery, ChildrenQueryVariables>;
export const NodePreviewDocument = new TypedDocumentString(`
    query NodePreview($id: ID!) {
  node(id: $id) {
    id
    parentId
    name
    kind
    size
    preview {
      kind
      thumbUrl
      largeUrl
      contentUrl
      status
      durationSec
      markdown
      subtitles {
        nodeId
        name
        label
        lang
        default
      }
      remux {
        ...RemuxFields
      }
    }
    playProgress {
      position
      duration
      finished
      updatedAt
    }
  }
}
    fragment RemuxFields on RemuxInfo {
  status
  progress
  url
  direct
  message
  subtitles {
    label
    lang
    url
    default
  }
}`) as unknown as TypedDocumentString<NodePreviewQuery, NodePreviewQueryVariables>;
export const RequestRemuxDocument = new TypedDocumentString(`
    mutation RequestRemux($nodeId: ID!) {
  requestRemux(nodeId: $nodeId) {
    ...RemuxFields
  }
}
    fragment RemuxFields on RemuxInfo {
  status
  progress
  url
  direct
  message
  subtitles {
    label
    lang
    url
    default
  }
}`) as unknown as TypedDocumentString<RequestRemuxMutation, RequestRemuxMutationVariables>;
export const RequestPreviewDocument = new TypedDocumentString(`
    mutation RequestPreview($nodeId: ID!) {
  requestPreview(nodeId: $nodeId) {
    kind
    status
    contentUrl
  }
}
    `) as unknown as TypedDocumentString<RequestPreviewMutation, RequestPreviewMutationVariables>;
export const NodeDocument = new TypedDocumentString(`
    query Node($id: ID!) {
  node(id: $id) {
    id
    parentId
    name
    kind
    size
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<NodeQuery, NodeQueryVariables>;
export const NodeDetailDocument = new TypedDocumentString(`
    query NodeDetail($id: ID!) {
  node(id: $id) {
    id
    parentId
    name
    kind
    size
    mime
    sha256
    createdAt
    updatedAt
    starred
    subtreeBytes
    subtreeCount
    statsStale
    preview {
      kind
      thumbUrl
    }
  }
}
    `) as unknown as TypedDocumentString<NodeDetailQuery, NodeDetailQueryVariables>;
export const CreateFolderDocument = new TypedDocumentString(`
    mutation CreateFolder($parentId: ID, $name: String!) {
  createFolder(parentId: $parentId, name: $name) {
    id
    parentId
    name
    kind
    size
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<CreateFolderMutation, CreateFolderMutationVariables>;
export const RenameNodeDocument = new TypedDocumentString(`
    mutation RenameNode($id: ID!, $name: String!) {
  renameNode(id: $id, name: $name) {
    id
    parentId
    name
    kind
    size
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<RenameNodeMutation, RenameNodeMutationVariables>;
export const RenameNodesDocument = new TypedDocumentString(`
    mutation RenameNodes($items: [RenameItem!]!) {
  renameNodes(items: $items) {
    id
    parentId
    name
    kind
    size
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<RenameNodesMutation, RenameNodesMutationVariables>;
export const MoveNodesDocument = new TypedDocumentString(`
    mutation MoveNodes($ids: [ID!]!, $targetParentId: ID) {
  moveNodes(ids: $ids, targetParentId: $targetParentId) {
    id
    parentId
    name
  }
}
    `) as unknown as TypedDocumentString<MoveNodesMutation, MoveNodesMutationVariables>;
export const DeleteNodesDocument = new TypedDocumentString(`
    mutation DeleteNodes($ids: [ID!]!) {
  deleteNodes(ids: $ids)
}
    `) as unknown as TypedDocumentString<DeleteNodesMutation, DeleteNodesMutationVariables>;
export const CopyNodesDocument = new TypedDocumentString(`
    mutation CopyNodes($ids: [ID!]!, $targetParentId: ID) {
  copyNodes(ids: $ids, targetParentId: $targetParentId) {
    id
    parentId
    name
  }
}
    `) as unknown as TypedDocumentString<CopyNodesMutation, CopyNodesMutationVariables>;
export const SearchNodesDocument = new TypedDocumentString(`
    query SearchNodes($q: String!, $cursor: String, $filter: SearchFilter) {
  searchNodes(q: $q, cursor: $cursor, filter: $filter) {
    items {
      id
      parentId
      name
      kind
      size
      updatedAt
      path
      preview {
        kind
        thumbUrl
      }
      formerName
      descriptionHit
    }
    nextCursor
    total
  }
}
    `) as unknown as TypedDocumentString<SearchNodesQuery, SearchNodesQueryVariables>;
export const SearchContentDocument = new TypedDocumentString(`
    query SearchContent($q: String!, $cursor: String, $filter: SearchFilter) {
  searchContent(q: $q, cursor: $cursor, filter: $filter) {
    items {
      node {
        id
        parentId
        name
        kind
        size
        mime
        updatedAt
        preview {
          kind
          thumbUrl
        }
      }
      snippet
      highlights {
        start
        length
      }
      page
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<SearchContentQuery, SearchContentQueryVariables>;
export const StarredNodesDocument = new TypedDocumentString(`
    query StarredNodes {
  starredNodes {
    ...QuickNode
  }
}
    fragment PlayProgressFields on PlayProgress {
  position
  duration
  finished
  updatedAt
}
fragment QuickNode on Node {
  id
  parentId
  name
  kind
  size
  subtreeBytes
  subtreeCount
  statsStale
  updatedAt
  openedAt
  starred
  path
  preview {
    kind
    thumbUrl
  }
  playProgress {
    ...PlayProgressFields
  }
}`) as unknown as TypedDocumentString<StarredNodesQuery, StarredNodesQueryVariables>;
export const RecentFilesDocument = new TypedDocumentString(`
    query RecentFiles {
  recentFiles {
    ...QuickNode
  }
}
    fragment PlayProgressFields on PlayProgress {
  position
  duration
  finished
  updatedAt
}
fragment QuickNode on Node {
  id
  parentId
  name
  kind
  size
  subtreeBytes
  subtreeCount
  statsStale
  updatedAt
  openedAt
  starred
  path
  preview {
    kind
    thumbUrl
  }
  playProgress {
    ...PlayProgressFields
  }
}`) as unknown as TypedDocumentString<RecentFilesQuery, RecentFilesQueryVariables>;
export const SetStarredDocument = new TypedDocumentString(`
    mutation SetStarred($ids: [ID!]!, $starred: Boolean!) {
  setStarred(ids: $ids, starred: $starred) {
    id
    starred
  }
}
    `) as unknown as TypedDocumentString<SetStarredMutation, SetStarredMutationVariables>;
export const MarkOpenedDocument = new TypedDocumentString(`
    mutation MarkOpened($nodeId: ID!) {
  markOpened(nodeId: $nodeId)
}
    `) as unknown as TypedDocumentString<MarkOpenedMutation, MarkOpenedMutationVariables>;
export const ClearRecentDocument = new TypedDocumentString(`
    mutation ClearRecent($ids: [ID!]) {
  clearRecent(ids: $ids)
}
    `) as unknown as TypedDocumentString<ClearRecentMutation, ClearRecentMutationVariables>;
export const FileVersionsDocument = new TypedDocumentString(`
    query FileVersions($nodeId: ID!) {
  fileVersions(nodeId: $nodeId) {
    items {
      id
      size
      savedAt
      replacedAt
      downloadUrl
    }
    keep
    keepDays
  }
}
    `) as unknown as TypedDocumentString<FileVersionsQuery, FileVersionsQueryVariables>;
export const NodeNameHistoryDocument = new TypedDocumentString(`
    query NodeNameHistory($nodeId: ID!) {
  nodeNameHistory(nodeId: $nodeId) {
    name
    at
    kind
  }
}
    `) as unknown as TypedDocumentString<NodeNameHistoryQuery, NodeNameHistoryQueryVariables>;
export const RestoreFileVersionDocument = new TypedDocumentString(`
    mutation RestoreFileVersion($id: ID!) {
  restoreFileVersion(id: $id) {
    id
    size
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<RestoreFileVersionMutation, RestoreFileVersionMutationVariables>;
export const DeleteFileVersionsDocument = new TypedDocumentString(`
    mutation DeleteFileVersions($ids: [ID!]!) {
  deleteFileVersions(ids: $ids)
}
    `) as unknown as TypedDocumentString<DeleteFileVersionsMutation, DeleteFileVersionsMutationVariables>;
export const PurgeFileVersionsDocument = new TypedDocumentString(`
    mutation PurgeFileVersions($nodeId: ID) {
  purgeFileVersions(nodeId: $nodeId)
}
    `) as unknown as TypedDocumentString<PurgeFileVersionsMutation, PurgeFileVersionsMutationVariables>;
export const TextFileDocument = new TypedDocumentString(`
    query TextFile($nodeId: ID!) {
  textFile(nodeId: $nodeId) {
    content
    sha256
    size
  }
}
    `) as unknown as TypedDocumentString<TextFileQuery, TextFileQueryVariables>;
export const SaveTextFileDocument = new TypedDocumentString(`
    mutation SaveTextFile($nodeId: ID!, $content: String!, $baseSha256: String) {
  saveTextFile(nodeId: $nodeId, content: $content, baseSha256: $baseSha256) {
    id
    size
    sha256
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<SaveTextFileMutation, SaveTextFileMutationVariables>;
export const CreateTextFileDocument = new TypedDocumentString(`
    mutation CreateTextFile($parentId: ID, $name: String!, $content: String) {
  createTextFile(parentId: $parentId, name: $name, content: $content) {
    id
    name
  }
}
    `) as unknown as TypedDocumentString<CreateTextFileMutation, CreateTextFileMutationVariables>;
export const NotificationsDocument = new TypedDocumentString(`
    query Notifications($cursor: String, $unreadOnly: Boolean) {
  notifications(cursor: $cursor, unreadOnly: $unreadOnly) {
    items {
      id
      kind
      level
      title
      body
      count
      target {
        kind
        id
        parentId
      }
      createdAt
      updatedAt
      read
    }
    nextCursor
  }
}
    `) as unknown as TypedDocumentString<NotificationsQuery, NotificationsQueryVariables>;
export const MarkNotificationsReadDocument = new TypedDocumentString(`
    mutation MarkNotificationsRead($ids: [ID!]) {
  markNotificationsRead(ids: $ids)
}
    `) as unknown as TypedDocumentString<MarkNotificationsReadMutation, MarkNotificationsReadMutationVariables>;
export const ClearNotificationsDocument = new TypedDocumentString(`
    mutation ClearNotifications {
  clearNotifications
}
    `) as unknown as TypedDocumentString<ClearNotificationsMutation, ClearNotificationsMutationVariables>;
export const NotifyChannelsDocument = new TypedDocumentString(`
    query NotifyChannels {
  notifyChannels {
    ...NotifyChannelFields
  }
}
    fragment NotifyChannelFields on NotifyChannel {
  id
  kind
  name
  enabled
  events
  url
  topic
  hasSecret
  secretHint
  lastOkAt
  lastError
  lastErrorAt
  createdAt
}`) as unknown as TypedDocumentString<NotifyChannelsQuery, NotifyChannelsQueryVariables>;
export const NotifyEventKindsDocument = new TypedDocumentString(`
    query NotifyEventKinds {
  notifyEventKinds {
    kind
    label
    defaultPush
    adminOnly
  }
}
    `) as unknown as TypedDocumentString<NotifyEventKindsQuery, NotifyEventKindsQueryVariables>;
export const CreateNotifyChannelDocument = new TypedDocumentString(`
    mutation CreateNotifyChannel($input: NotifyChannelInput!) {
  createNotifyChannel(input: $input) {
    ...NotifyChannelFields
  }
}
    fragment NotifyChannelFields on NotifyChannel {
  id
  kind
  name
  enabled
  events
  url
  topic
  hasSecret
  secretHint
  lastOkAt
  lastError
  lastErrorAt
  createdAt
}`) as unknown as TypedDocumentString<CreateNotifyChannelMutation, CreateNotifyChannelMutationVariables>;
export const UpdateNotifyChannelDocument = new TypedDocumentString(`
    mutation UpdateNotifyChannel($id: ID!, $input: NotifyChannelInput!) {
  updateNotifyChannel(id: $id, input: $input) {
    ...NotifyChannelFields
  }
}
    fragment NotifyChannelFields on NotifyChannel {
  id
  kind
  name
  enabled
  events
  url
  topic
  hasSecret
  secretHint
  lastOkAt
  lastError
  lastErrorAt
  createdAt
}`) as unknown as TypedDocumentString<UpdateNotifyChannelMutation, UpdateNotifyChannelMutationVariables>;
export const DeleteNotifyChannelDocument = new TypedDocumentString(`
    mutation DeleteNotifyChannel($id: ID!) {
  deleteNotifyChannel(id: $id)
}
    `) as unknown as TypedDocumentString<DeleteNotifyChannelMutation, DeleteNotifyChannelMutationVariables>;
export const TestNotifyChannelDocument = new TypedDocumentString(`
    mutation TestNotifyChannel($id: ID!) {
  testNotifyChannel(id: $id)
}
    `) as unknown as TypedDocumentString<TestNotifyChannelMutation, TestNotifyChannelMutationVariables>;
export const SessionsDocument = new TypedDocumentString(`
    query Sessions {
  sessions {
    familyId
    userAgent
    ip
    createdAt
    lastSeenAt
    revokedAt
    active
    current
  }
}
    `) as unknown as TypedDocumentString<SessionsQuery, SessionsQueryVariables>;
export const RevokeSessionDocument = new TypedDocumentString(`
    mutation RevokeSession($familyId: ID!) {
  revokeSession(familyId: $familyId)
}
    `) as unknown as TypedDocumentString<RevokeSessionMutation, RevokeSessionMutationVariables>;
export const CreateShareDocument = new TypedDocumentString(`
    mutation CreateShare($nodeId: ID!, $password: String, $expiresAt: Time, $allowUpload: Boolean) {
  createShare(
    nodeId: $nodeId
    password: $password
    expiresAt: $expiresAt
    allowUpload: $allowUpload
  ) {
    id
    token
    hasPassword
    allowUpload
    expiresAt
    createdAt
    node {
      id
      name
      kind
    }
  }
}
    `) as unknown as TypedDocumentString<CreateShareMutation, CreateShareMutationVariables>;
export const RevokeShareDocument = new TypedDocumentString(`
    mutation RevokeShare($id: ID!) {
  revokeShare(id: $id)
}
    `) as unknown as TypedDocumentString<RevokeShareMutation, RevokeShareMutationVariables>;
export const SetShareUploadDocument = new TypedDocumentString(`
    mutation SetShareUpload($id: ID!, $allow: Boolean!) {
  setShareUpload(id: $id, allow: $allow)
}
    `) as unknown as TypedDocumentString<SetShareUploadMutation, SetShareUploadMutationVariables>;
export const MySharesDocument = new TypedDocumentString(`
    query MyShares {
  myShares {
    id
    token
    hasPassword
    allowUpload
    expiresAt
    createdAt
    visitStats {
      verifyCount
      downloadCount
      uploadCount
      lastVisitAt
      lastVisitKind
    }
    node {
      id
      name
      kind
    }
  }
}
    `) as unknown as TypedDocumentString<MySharesQuery, MySharesQueryVariables>;
export const ShareVisitsDocument = new TypedDocumentString(`
    query ShareVisits($shareId: ID!, $limit: Int) {
  shareVisits(shareId: $shareId, limit: $limit) {
    kind
    ip
    userAgent
    detail
    createdAt
  }
}
    `) as unknown as TypedDocumentString<ShareVisitsQuery, ShareVisitsQueryVariables>;
export const ShareInfoDocument = new TypedDocumentString(`
    query ShareInfo($token: String!) {
  shareInfo(token: $token) {
    token
    name
    kind
    needPassword
    expired
    allowUpload
    expiresAt
    size
    fileCount
  }
}
    `) as unknown as TypedDocumentString<ShareInfoQuery, ShareInfoQueryVariables>;
export const VerifySharePasswordDocument = new TypedDocumentString(`
    mutation VerifySharePassword($token: String!, $password: String!) {
  verifySharePassword(token: $token, password: $password) {
    accessToken
  }
}
    `) as unknown as TypedDocumentString<VerifySharePasswordMutation, VerifySharePasswordMutationVariables>;
export const ShareRootDocument = new TypedDocumentString(`
    query ShareRoot {
  shareRoot {
    id
    name
    kind
    size
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<ShareRootQuery, ShareRootQueryVariables>;
export const ShareInitUploadDocument = new TypedDocumentString(`
    mutation ShareInitUpload($parentId: ID!, $name: String!, $size: Int64!, $uploaderName: String) {
  shareInitUpload(
    parentId: $parentId
    name: $name
    size: $size
    uploaderName: $uploaderName
  ) {
    ...CollectSessionFields
  }
}
    fragment CollectSessionFields on UploadSession {
  id
  partSize
  partUrls {
    partNumber
    url
  }
  uploadedParts
  expiresAt
  status
}`) as unknown as TypedDocumentString<ShareInitUploadMutation, ShareInitUploadMutationVariables>;
export const ShareUploadSessionDocument = new TypedDocumentString(`
    query ShareUploadSession($id: ID!) {
  shareUploadSession(id: $id) {
    ...CollectSessionFields
  }
}
    fragment CollectSessionFields on UploadSession {
  id
  partSize
  partUrls {
    partNumber
    url
  }
  uploadedParts
  expiresAt
  status
}`) as unknown as TypedDocumentString<ShareUploadSessionQuery, ShareUploadSessionQueryVariables>;
export const ShareCompleteUploadDocument = new TypedDocumentString(`
    mutation ShareCompleteUpload($sessionId: ID!, $etags: [PartEtag!]!) {
  shareCompleteUpload(sessionId: $sessionId, etags: $etags) {
    id
    name
    size
  }
}
    `) as unknown as TypedDocumentString<ShareCompleteUploadMutation, ShareCompleteUploadMutationVariables>;
export const ShareAbortUploadDocument = new TypedDocumentString(`
    mutation ShareAbortUpload($sessionId: ID!) {
  shareAbortUpload(sessionId: $sessionId)
}
    `) as unknown as TypedDocumentString<ShareAbortUploadMutation, ShareAbortUploadMutationVariables>;
export const ShareEnsureFolderDocument = new TypedDocumentString(`
    mutation ShareEnsureFolder($parentId: ID!, $name: String!, $uploaderName: String) {
  shareEnsureFolder(parentId: $parentId, name: $name, uploaderName: $uploaderName) {
    id
    name
  }
}
    `) as unknown as TypedDocumentString<ShareEnsureFolderMutation, ShareEnsureFolderMutationVariables>;
export const SpaceOverviewDocument = new TypedDocumentString(`
    query SpaceOverview {
  spaceOverview {
    usedBytes
    quotaBytes
    trashFiles
    trashBytes
    byType {
      category
      files
      bytes
    }
    duplicateGroups
    duplicateBytes
    versionFiles
    versionBytes
  }
}
    `) as unknown as TypedDocumentString<SpaceOverviewQuery, SpaceOverviewQueryVariables>;
export const SpaceFoldersDocument = new TypedDocumentString(`
    query SpaceFolders($parentId: ID) {
  spaceFolders(parentId: $parentId) {
    path
    folders {
      id
      parentId
      name
      kind
      subtreeBytes
      subtreeCount
      statsStale
      updatedAt
    }
    looseFiles
    looseBytes
  }
}
    `) as unknown as TypedDocumentString<SpaceFoldersQuery, SpaceFoldersQueryVariables>;
export const SpaceLargeFilesDocument = new TypedDocumentString(`
    query SpaceLargeFiles($category: FileCategory, $limit: Int) {
  spaceLargeFiles(category: $category, limit: $limit) {
    ...SpaceFileFields
  }
}
    fragment SpaceFileFields on SpaceFile {
  node {
    id
    parentId
    name
    kind
    size
    mime
    updatedAt
    preview {
      kind
      thumbUrl
    }
  }
  path
  category
}`) as unknown as TypedDocumentString<SpaceLargeFilesQuery, SpaceLargeFilesQueryVariables>;
export const SpaceStaleFilesDocument = new TypedDocumentString(`
    query SpaceStaleFiles($days: Int, $minSize: Int64, $limit: Int) {
  spaceStaleFiles(days: $days, minSize: $minSize, limit: $limit) {
    ...SpaceFileFields
  }
}
    fragment SpaceFileFields on SpaceFile {
  node {
    id
    parentId
    name
    kind
    size
    mime
    updatedAt
    preview {
      kind
      thumbUrl
    }
  }
  path
  category
}`) as unknown as TypedDocumentString<SpaceStaleFilesQuery, SpaceStaleFilesQueryVariables>;
export const SpaceDuplicatesDocument = new TypedDocumentString(`
    query SpaceDuplicates($offset: Int, $limit: Int) {
  spaceDuplicates(offset: $offset, limit: $limit) {
    items {
      sha256
      size
      copies
      files {
        ...SpaceFileFields
      }
    }
    nextOffset
  }
}
    fragment SpaceFileFields on SpaceFile {
  node {
    id
    parentId
    name
    kind
    size
    mime
    updatedAt
    preview {
      kind
      thumbUrl
    }
  }
  path
  category
}`) as unknown as TypedDocumentString<SpaceDuplicatesQuery, SpaceDuplicatesQueryVariables>;
export const SpaceEmptyFoldersDocument = new TypedDocumentString(`
    query SpaceEmptyFolders($limit: Int) {
  spaceEmptyFolders(limit: $limit) {
    ...SpaceFileFields
  }
}
    fragment SpaceFileFields on SpaceFile {
  node {
    id
    parentId
    name
    kind
    size
    mime
    updatedAt
    preview {
      kind
      thumbUrl
    }
  }
  path
  category
}`) as unknown as TypedDocumentString<SpaceEmptyFoldersQuery, SpaceEmptyFoldersQueryVariables>;
export const SpaceIdleDocument = new TypedDocumentString(`
    query SpaceIdle {
  spaceIdle {
    shares {
      id
      token
      nodeId
      name
      kind
      expiresAt
      createdAt
      lastVisitAt
      expired
    }
    links {
      id
      nodeId
      name
      expiresAt
      createdAt
      lastHitAt
      hits
      expired
    }
    requests {
      id
      title
      folderId
      expiresAt
      createdAt
    }
  }
}
    `) as unknown as TypedDocumentString<SpaceIdleQuery, SpaceIdleQueryVariables>;
export const AdminStorageDocument = new TypedDocumentString(`
    query AdminStorage {
  adminStorage {
    logicalBytes
    physicalBytes
    blobs
    pendingGcBytes
    derivativeBytes
    derivatives
    textIndexBytes
    activityBytes
  }
}
    `) as unknown as TypedDocumentString<AdminStorageQuery, AdminStorageQueryVariables>;
export const TrashDocument = new TypedDocumentString(`
    query Trash($cursor: String) {
  trash(cursor: $cursor) {
    items {
      id
      parentId
      name
      kind
      size
      updatedAt
      deletedAt
      purgeAt
      preview {
        kind
        thumbUrl
      }
    }
    nextCursor
    total
  }
}
    `) as unknown as TypedDocumentString<TrashQuery, TrashQueryVariables>;
export const RestoreNodesDocument = new TypedDocumentString(`
    mutation RestoreNodes($ids: [ID!]!) {
  restoreNodes(ids: $ids) {
    id
    parentId
    name
  }
}
    `) as unknown as TypedDocumentString<RestoreNodesMutation, RestoreNodesMutationVariables>;
export const PurgeNodesDocument = new TypedDocumentString(`
    mutation PurgeNodes($ids: [ID!]!) {
  purgeNodes(ids: $ids)
}
    `) as unknown as TypedDocumentString<PurgeNodesMutation, PurgeNodesMutationVariables>;
export const PurgeTrashDocument = new TypedDocumentString(`
    mutation PurgeTrash {
  purgeTrash
}
    `) as unknown as TypedDocumentString<PurgeTrashMutation, PurgeTrashMutationVariables>;
export const InitUploadDocument = new TypedDocumentString(`
    mutation InitUpload($parentId: ID, $name: String!, $sha256: String!, $size: Int64!, $replace: Boolean) {
  initUpload(
    parentId: $parentId
    name: $name
    sha256: $sha256
    size: $size
    replace: $replace
  ) {
    instant
    node {
      id
      parentId
      name
      kind
      size
      updatedAt
    }
    session {
      id
      partSize
      partUrls {
        partNumber
        url
      }
      uploadedParts
      expiresAt
      status
    }
  }
}
    `) as unknown as TypedDocumentString<InitUploadMutation, InitUploadMutationVariables>;
export const CompleteUploadDocument = new TypedDocumentString(`
    mutation CompleteUpload($sessionId: ID!, $etags: [PartEtag!]!) {
  completeUpload(sessionId: $sessionId, etags: $etags) {
    id
    parentId
    name
    kind
    size
    updatedAt
  }
}
    `) as unknown as TypedDocumentString<CompleteUploadMutation, CompleteUploadMutationVariables>;
export const AbortUploadDocument = new TypedDocumentString(`
    mutation AbortUpload($sessionId: ID!) {
  abortUpload(sessionId: $sessionId)
}
    `) as unknown as TypedDocumentString<AbortUploadMutation, AbortUploadMutationVariables>;
export const UploadSessionDocument = new TypedDocumentString(`
    query UploadSession($id: ID!) {
  uploadSession(id: $id) {
    id
    partSize
    partUrls {
      partNumber
      url
    }
    uploadedParts
    expiresAt
    status
  }
}
    `) as unknown as TypedDocumentString<UploadSessionQuery, UploadSessionQueryVariables>;
export const NodeDownloadUrlDocument = new TypedDocumentString(`
    query NodeDownloadUrl($id: ID!) {
  node(id: $id) {
    id
    downloadUrl
  }
}
    `) as unknown as TypedDocumentString<NodeDownloadUrlQuery, NodeDownloadUrlQueryVariables>;