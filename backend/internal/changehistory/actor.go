package changehistory

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type actorKey struct{}

func WithActor(ctx context.Context, actor string) context.Context {
	return context.WithValue(ctx, actorKey{}, actor)
}

func SetActor(ctx context.Context, tx pgx.Tx) error {
	actor, _ := ctx.Value(actorKey{}).(string)
	if actor == "" {
		return nil
	}
	_, err := tx.Exec(ctx, "SELECT set_config('commerce.admin_actor', $1, true)", actor)
	return err
}
