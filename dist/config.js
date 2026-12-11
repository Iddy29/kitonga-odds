window.KITONGA_CONFIG = {
  // Set your n8n Webhook URL here (GET endpoint returning daily matches + real team logos)
  n8nWebhookUrl: 'http://localhost:5678/webhook/daily-matches',
  // Auto-refresh interval in minutes (0 to disable)
  refreshMinutes: 5,
  // AI API configuration for automatic match analysis & winner predictions.
  // Leave aiApiKey empty: this file is public. Set AI_API_KEY on the server
  // (Render environment variable) or in Admin Panel -> APIs instead.
  aiApiUrl: 'https://api.river.ai/v1/chat/completions',
  aiApiKey: '',
  aiModel: 'deepseek-ai/DeepSeek-V4.1-Flash'
};
