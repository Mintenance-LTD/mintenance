import { persistedJob } from '@mintenance/api-contracts';
import { logger } from '../../utils/logger';
import { JobService } from '../JobService';
import { MessagingService } from '../MessagingService';
import { UserService } from '../UserService';
import type {
  OfflineAction,
  JobData,
  BidData,
  MessageData,
  ProfileData,
} from './types';

/**
 * Executes queued offline actions by dispatching to the appropriate service.
 * Also provides fetchServerData for conflict detection in ConflictManager.
 * Services are imported normally so an action cannot trigger a late module
 * load after the caller or test environment has already torn down.
 */
export class ActionExecutor {
  async executeAction(action: OfflineAction): Promise<void> {
    const { type, entity, data } = action;
    logger.debug('Executing offline action', {
      type,
      entity,
      actionId: action.id,
    });

    switch (entity) {
      case 'job':
        await this.executeJobAction(type, data);
        break;
      case 'bid':
        await this.executeBidAction(type, data);
        break;
      case 'message':
        await this.executeMessageAction(type, data);
        break;
      case 'profile':
        await this.executeProfileAction(type, data);
        break;
      default:
        throw new Error(`Unknown entity type: ${entity}`);
    }
  }

  private async executeJobAction(
    type: OfflineAction['type'],
    data: unknown
  ): Promise<void> {
    const payload = this.parseData<Record<string, unknown>>(data);
    const jobData = payload as JobData;
    switch (type) {
      case 'CREATE':
        {
          const job = await JobService.createJob(
            payload as Parameters<typeof JobService.createJob>[0]
          );
          if (!persistedJob.safeParse(job).success)
            throw new Error(
              'Job not confirmed. Check your jobs before retrying.'
            );
        }
        break;
      case 'UPDATE':
        if (!jobData.jobId || !jobData.status) {
          throw new Error('update job action is missing jobId or status');
        }
        await JobService.updateJobStatus(
          jobData.jobId,
          jobData.status as Parameters<typeof JobService.updateJobStatus>[1],
          jobData.contractorId
        );
        break;
      default:
        throw new Error(`Unsupported job action: ${type}`);
    }
  }

  private async executeBidAction(
    type: OfflineAction['type'],
    data: unknown
  ): Promise<void> {
    const bidData = this.parseData<BidData>(data);
    switch (type) {
      case 'CREATE':
        await JobService.submitBid(
          bidData as Parameters<typeof JobService.submitBid>[0]
        );
        break;
      case 'UPDATE':
        if (bidData.status === 'accepted') {
          // Audit step 11 (2026-04-29): JobService.acceptBid now
          // requires both bidId + jobId. The offline action that
          // queued this UPDATE should have populated both fields
          // (see useAcceptBid → ContractorAssignment), so a missing
          // jobId is a programmer bug, not a runtime condition.
          if (!bidData.bidId || !bidData.jobId) {
            throw new Error(
              `acceptBid replay missing required ids (bidId=${bidData.bidId}, jobId=${bidData.jobId})`
            );
          }
          await JobService.acceptBid(bidData.bidId, bidData.jobId);
        }
        break;
      default:
        throw new Error(`Unsupported bid action: ${type}`);
    }
  }

  private async executeMessageAction(
    type: OfflineAction['type'],
    data: unknown
  ): Promise<void> {
    const messageData = this.parseData<MessageData>(data);
    switch (type) {
      case 'CREATE':
        {
          const sent = await MessagingService.sendMessage(
            messageData.jobId,
            messageData.receiverId,
            messageData.messageText ?? messageData.message ?? '',
            messageData.senderId,
            messageData.messageType ?? 'text',
            messageData.attachmentUrl
          );
          if (!sent?.id || sent.id.startsWith('temp_'))
            throw new Error(
              'Delivery unconfirmed. Check the conversation before retrying.'
            );
        }
        break;
      default:
        throw new Error(`Unsupported message action: ${type}`);
    }
  }

  private async executeProfileAction(
    type: OfflineAction['type'],
    data: unknown
  ): Promise<void> {
    const profileData = this.parseData<ProfileData>(data);
    switch (type) {
      case 'UPDATE':
        if (!profileData.updates) {
          throw new Error('update profile action is missing updates');
        }
        if (
          !(await UserService.updateUserProfile(
            profileData.userId,
            profileData.updates
          ))
        )
          throw new Error('Profile update was not confirmed.');
        break;
      default:
        throw new Error(`Unsupported profile action: ${type}`);
    }
  }

  /** Fetch current server data for conflict detection */
  async fetchServerData(entity: string, entityId: string): Promise<unknown> {
    try {
      switch (entity) {
        case 'job': {
          return await JobService.getJobById(entityId);
        }
        case 'bid': {
          // NOTE: this fetchServerData is currently unused — ConflictManager
          // has its own copy which is the live conflict-detection path. The
          // previous body here had the same bid bug (calling getBidsByJob with
          // a bidId), so it is intentionally a no-op rather than a wrong fetch.
          // A real by-id fetch needs the jobId (bids are nested under
          // /api/jobs/:jobId/bids/:bidId); see ConflictManager.fetchServerData
          // + JobService.getBidById for the wired implementation.
          return null;
        }
        case 'profile': {
          return await UserService.getUserProfile(entityId);
        }
        case 'message':
          return null; // Messages are append-only, no conflicts
        default:
          logger.warn('Unknown entity type for conflict detection:', entity);
          return null;
      }
    } catch (error) {
      logger.error('Failed to fetch server data:', error);
      return null;
    }
  }

  private parseData<T>(data: unknown): T {
    if (typeof data !== 'string') return data as T;
    try {
      return JSON.parse(data) as T;
    } catch {
      return data as T;
    }
  }
}
