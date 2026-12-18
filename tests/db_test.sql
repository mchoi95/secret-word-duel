-- Run as superuser: checks scoring + permissions
\set ON_ERROR_STOP 1
select swd_private.score_guess('APPLE','PAPAL') = 'yygxy' as dup_ok,
       swd_private.score_guess('CHAI','CHAI') = 'gggg' as exact_ok,
       swd_private.score_guess('LLAMA','ALLOT') = 'ygyxx' as llama_ok,
       swd_private.score_guess('SPEED','EERIE') = 'yyxxx' as eerie_ok,
       swd_private.score_guess('ABBEY','KEBAB') = 'xygyy' as kebab_ok;
select swd_private.points_for(true,1,false)=6 a, swd_private.points_for(true,6,true)=0 b, swd_private.points_for(false,6,false)=0 c, swd_private.points_for(true,3,true)=3 d;
set role anon;
-- direct table access must fail
do $$ begin
  begin perform * from public.swd_rounds; raise exception 'LEAK rounds'; exception when insufficient_privilege then raise notice 'rounds locked OK'; end;
  begin perform * from public.swd_games; raise exception 'LEAK games'; exception when insufficient_privilege then raise notice 'games locked OK'; end;
  begin perform swd_private.score_guess('AB','AB'); raise exception 'LEAK private'; exception when insufficient_privilege then raise notice 'private fn locked OK'; end;
end $$;
reset role;
