/**
 * Thrown when an entity would publish discovery to, or receive commands from,
 * a topic that already belongs to another registered entity.
 * Rename one of the entities (topics are derived from cleaned names) or configure
 * a different explicit command topic.
 */
export class TopicCollisionError extends Error {
  constructor(
    readonly topic: string,
    readonly ownerName: string,
    readonly entityName: string,
  ) {
    super(`MQTT topic ${topic} of entity "${entityName}" is already used by entity "${ownerName}"`);
    this.name = 'TopicCollisionError';
  }
}
