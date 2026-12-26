-- Issue #806: two more kinds of company document, "customer_list" and "adoption_matrix". They are ordinary documents (tables written by people); no customer
-- database and no new table. Forward-only: the kind check gets two more values. No data is touched and no function is replaced.

alter table public.workspace_documents drop constraint workspace_documents_kind_check;
alter table public.workspace_documents add constraint workspace_documents_kind_check
  check (kind in ('vision', 'strategy', 'north_star', 'competitive', 'personas', 'weekly_update', 'release_notes', 'quarter_plan',
                  'impact_map', 'market_sizing', 'canvas', 'prioritisation', 'customer_list', 'adoption_matrix', 'other'));
