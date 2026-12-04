window.KITONGA_CONFIG = {
  // Set your n8n Webhook URL here (GET endpoint returning daily matches + real team logos)
  n8nWebhookUrl: 'http://localhost:5678/webhook/daily-matches',
  // Auto-refresh interval in minutes (0 to disable)
  refreshMinutes: 5,
  // AI API configuration for automatic match analysis & winner predictions
  aiApiUrl: 'https://api.river.ai/v1/chat/completions',
  aiApiKey: 'rv_vBSIi2QZ-fkdrwCPJL3_YrZgXoO0HJeWKd3_94_hvcs',
  aiModel: 'deepseek-ai/DeepSeek-V4.1-Flash'
};
