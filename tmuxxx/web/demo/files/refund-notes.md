---
ticket: MEM-230
status: spec
client: Memento Mori
---

# Refunds

The app tells you the day you die. Some users would like their money back, and the client wants one rule for all of them.

## Who asks

| Who | Why | Refund |
|---|---|---|
| New users | They didn't like the date | Within 14 days |
| Long-time users | They stopped looking | No |
| Relatives | The date was right | No, but be nice |

> [!warning] Not settled
> What happens when the app gets the date wrong? The user is still alive to complain.

## What the client said

- Refunds go back to the card that paid.
- "We can't call it a lifetime plan."
- Support answers within two days, or sooner if the date is close.

## To do

- [x] Ask how many refunds there were last year
- [x] Read the shop's own terms
- [ ] Decide what a wrong date is worth
- [ ] Write the spec

## The check today

```php
function can_refund( $order ) {
	return $order->age_in_days() <= 14;
}
```
