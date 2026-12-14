# Asked for, not built

Kept here rather than in a conversation, because a conversation gets summarised and the
wording goes with it.

## An agent that enters data and fills applications
Asked for by the owner, 13 December 2026, explicitly as a later thing.

Insurance, mortgage and tax applications, filled and entered rather than drafted. This is a
different kind of capability from everything else on the board, and three things about it
need settling before any of it is designed:

- **It is regulated work under the owner's own licences.** A mortgage application is submitted
  under NMLS 781476; a return is filed under his PTIN and EFIN. An agent that enters the data
  does not carry the licence — he does. Whatever is built, a human review before submission
  is not a feature to be traded away for speed.
- **It needs the identifiers the board is built to refuse.** Applications want Social Security
  numbers, account numbers and dates of birth. The board's rules block those from items and
  drafts today, and the assistant will not type them. So either the agent prepares everything
  except those fields and he enters them, or the data path is designed to carry them with
  controls this board does not currently have.
- **Entering is not drafting.** Every write the board does today is one narrow, idempotent
  function in one system. Filling a third party's application form is a different problem:
  the board would be acting in someone else's system, where a mistake is not a bad sentence
  but a wrong filing.

None of that makes it a bad idea. It makes it a design problem to open deliberately rather
than extend into.
