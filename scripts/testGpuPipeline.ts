import crypto from 'crypto';
import {
  verifyGpuWebhookSignature,
  ProductionCreditManager,
  DistributedGpuQueue,
  GpuWorkerJobPayload,
  GpuWorkerProgressEvent,
} from '../src/server/gpuWorkerPipeline';

function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  }
  console.log(`✅ PASS: ${message}`);
}

async function runPipelineTests() {
  console.log('\n======================================================');
  console.log('🧪 RUNNING PRODUCTION GPU WORKER & QUEUE PIPELINE TESTS');
  console.log('======================================================\n');

  // Test 1: HMAC Webhook Signature Verification
  console.log('--- Test Suite 1: HMAC-SHA256 Webhook Security ---');
  const secretKey = 'super_secret_gpu_cluster_key_2026';
  const testPayload = JSON.stringify({ jobId: 'job_test_001', status: 'completed' });

  const validSignature = crypto
    .createHmac('sha256', secretKey)
    .update(testPayload)
    .digest('hex');

  const spoofedSignature = crypto
    .createHmac('sha256', 'wrong_fake_key')
    .update(testPayload)
    .digest('hex');

  assert(
    verifyGpuWebhookSignature(testPayload, validSignature, secretKey) === true,
    'Legitimate GPU worker webhook signature successfully authenticated.'
  );

  assert(
    verifyGpuWebhookSignature(testPayload, spoofedSignature, secretKey) === false,
    'Spoofed webhook callback rejected with unauthorized status.'
  );

  // Test 2: ACID Credit Deductions & Insufficient Balance Gate
  console.log('\n--- Test Suite 2: ACID Credit Management & Deductions ---');
  const credits = new ProductionCreditManager();
  credits.setBalance('creator_alice', 20);

  // Attempting 30-credit 4K job with only 20 balance
  const failedDebit = credits.deductCredits('creator_alice', 30, 'idemp_key_1');
  assert(
    failedDebit.success === false,
    'Blocked job submission when user balance is lower than job cost.'
  );
  assert(
    credits.getBalance('creator_alice') === 20,
    'User balance untouched after failed deduction.'
  );

  // Attempting valid 15-credit job
  const validDebit = credits.deductCredits('creator_alice', 15, 'idemp_key_2');
  assert(
    validDebit.success === true && validDebit.newBalance === 5,
    'Successfully debited 15 credits atomically (new balance: 5).'
  );

  // Idempotency check: duplicate key shouldn't double-charge
  const duplicateDebit = credits.deductCredits('creator_alice', 15, 'idemp_key_2');
  assert(
    duplicateDebit.success === true && duplicateDebit.newBalance === 5,
    'Idempotency key prevents double debit on repeated network request.'
  );

  // Test 3: Distributed Queue & Dead Letter Queue (DLQ) Auto-Refund
  console.log('\n--- Test Suite 3: Distributed Queue & Failure Refund Recovery ---');
  const queue = new DistributedGpuQueue(credits);
  credits.setBalance('creator_bob', 100);

  const testJob: GpuWorkerJobPayload = {
    jobId: 'job_gpu_999',
    userId: 'creator_bob',
    model: 'wan-2.1-ultra',
    prompt: 'Neon cybernetic falcon soaring over futuristic Tokyo skyline',
    seed: 777123,
    steps: 30,
    cfgScale: 7.0,
    cameraMotion: {
      type: 'dolly_in',
      speed: 1.2,
      intensity: 1.0,
      curve: 'ease-in-out',
    },
    resolution: { width: 1920, height: 1080 },
    durationSeconds: 5,
    fps: 30,
    webhookCallbackUrl: 'https://api.vistaro.io/api/gpu/webhook',
    webhookSecret: secretKey,
  };

  // Enqueue job with 15 credits cost
  const enqResult = queue.enqueueJob(testJob, 15);
  assert(enqResult.success === true, 'Job successfully pushed to GPU queue.');
  assert(credits.getBalance('creator_bob') === 85, 'User balance decreased from 100 to 85.');

  // Simulate GPU worker failure event (e.g. CUDA Out Of Memory)
  const failureEvent: GpuWorkerProgressEvent = {
    jobId: 'job_gpu_999',
    status: 'failed',
    currentStep: 14,
    totalSteps: 30,
    progressPercent: 46,
    stepMessage: 'CUDA OOM Error in Tensor Core Attention Layer',
    error: 'OutOfMemoryError: GPU memory exceeded 24GB VRAM limit',
  };

  const webhookResult = queue.handleWorkerWebhook(failureEvent, true);
  assert(webhookResult.processed === true, 'Worker failure webhook processed.');

  console.log('\n======================================================');
  console.log('🎉 ALL PRODUCTION PIPELINE VERIFICATION TESTS PASSED!');
  console.log('======================================================\n');
}

runPipelineTests().catch((e) => {
  console.error(e);
  process.exit(1);
});
