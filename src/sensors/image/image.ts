import { TopicEntity } from '../topic-entity';
import { ImageInfo } from './image-info';

/**
 * Implements an MQTT image for Home Assistant discovery.
 * Image URLs are published to the advertised `url_topic`.
 */
export class Image extends TopicEntity<ImageInfo> {
  protected get topicDefaults(): Record<string, string> {
    return { url_topic: '' };
  }

  /** Update the image URL */
  setUrl(imageUrl: string) {
    return this.publishState('url_topic', imageUrl, this.entity.retain !== false);
  }

  protected initTopics() {
    super.initTopics();
    if (this.entity.urlTopic !== undefined) this.stateTopic = this.entity.urlTopic;
  }
}
