import { FRAUD_WINDOW_SECONDS } from '../../shared/config';
import { RuleBasedFraudEngine, type FraudEngine, type FraudDataStore } from './engine';

/**
 * The single place where the fraud engine is chosen.
 * Replacing the rule-based check with a real model means writing one more class
 * that implements FraudEngine and returning it here. Nothing else changes.
 */
export function createFraudEngine(store: FraudDataStore, windowSeconds = FRAUD_WINDOW_SECONDS): FraudEngine {
  return new RuleBasedFraudEngine(store, windowSeconds);
}
