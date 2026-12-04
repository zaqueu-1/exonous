# Celery with Django

## Task design

- `@shared_task(name="billing.send_invoice")`: explicit name so a module move does not orphan queued messages.
- Pass ids, never model instances; reload inside the task.
- Make the body idempotent: an update guarded by a status filter (`filter(status=PENDING).update(...)`), so a redelivery is a no-op.

## Retries and limits

```python
@shared_task(
    autoretry_for=(ConnectionError, TimeoutError),
    retry_backoff=True, retry_backoff_max=600, retry_jitter=True,
    max_retries=5, soft_time_limit=50, time_limit=60,
)
def sync_account(account_id: int) -> None: ...
```

- Retry only transient errors; permanent failures should fail loudly.
- Server-supplied wait (rate-limit header): declare the task with `bind=True`, then `raise self.retry(exc=exc, countdown=wait)`.
- Keep `soft_time_limit` below `time_limit`; catch `SoftTimeLimitExceeded` to clean up before the hard kill.

## Publish after commit

A task sent inside a transaction can run before the rows are visible, or survive a rollback.

```python
sync_account.delay_on_commit(account.pk)  # Celery 5.4+ Django task class
transaction.on_commit(lambda: sync_account.delay(account.pk))  # older
```

`delay_on_commit` returns no task id. Django `TestCase` never commits, so on-commit callbacks do not fire unless captured (`captureOnCommitCallbacks(execute=True)`).

## Delivery guarantees

Late acknowledgement (`acks_late`) means redelivery after a worker crash: enable it per task, only when the body is idempotent.

## Beat

Schedule in code (`beat_schedule`) or in the DB (`django-celery-beat`). Run beat as its own process, never embedded in a production worker.

## Canvas

`chain` for sequential steps, `group` for fan-out, `chord` for fan-in with a callback. Keep payloads small (ids).

## Testing

- Unit-test the task function by calling it directly.
- Eager mode (`task_always_eager`) only for the integration path; set `task_eager_propagates` so errors and retries surface.
- Keep real-broker tests (`celery_worker` fixture) separate; an eager pass is not evidence that a worker runs the task.
