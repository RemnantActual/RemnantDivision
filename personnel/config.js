// Where the personnel site talks to Core Systems. None of these are secrets: everything through the
// webhook is sealed to siteKey, and only Core Systems holds the other half.
//   clientId  Core Systems' Discord application ID (Developer Portal > OAuth2). Its Redirects list
//             must hold this page's address exactly, e.g. https://remnantactual.github.io/RemnantDivision/personnel/
//   webhook   (fallback; Core Systems keeps the live one in hook.json) the "Personnel" webhook Core Systems makes in config personnel.mailChannel, as "id/token"
//             (Channel settings > Integrations > Webhooks > Personnel > Copy Webhook URL, the part after /webhooks/)
//   siteKey   printed in Core Systems' log on start: "Personnel mailbox: ready in #... Site key: ..."
export default {
  clientId: "1584422760925495458",
  webhook: "1584778005149126696/fsEzPH6UMWrS6gN4j9W7bmXMPYReUF8TN9ObqQWoWwJg8VQuxrhLwlRYtX-7SEaGzzAB",
  siteKey: "BDqSAB1wXf9utyUu1fe-l3Z-q8p2AxPJhnjM3FIxGJ4slUlZ3sRf49pJq7t_PMWq-QQ_CPReVnYzQkKPb4NZjw8"
};
