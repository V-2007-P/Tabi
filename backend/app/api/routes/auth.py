"""Email/password authentication and Resend email verification routes."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import (
    clear_session_cookie,
    create_user_session,
    get_current_user,
    hash_password,
    hash_session_token,
    mint_session_token,
    revoke_all_user_sessions,
    revoke_session_by_token,
    set_session_cookie,
    verify_password,
)
from app.core.config import get_admin_email_allowlist, settings
from app.core.rate_limit import enforce_auth_rate_limit
from app.core.security import encrypt_recovery_token
from app.db.models import EmailOutbox, EmailVerificationToken, PasswordResetToken, User
from app.db.session import get_db
from app.schemas.auth import (
    ForgotPasswordRequest,
    ForgotPasswordResponse,
    LoginRequest,
    LogoutResponse,
    ResendVerificationRequest,
    ResendVerificationResponse,
    ResetPasswordRequest,
    ResetPasswordResponse,
    SignupRequest,
    SignupResponse,
    UserOut,
    VerifyEmailRequest,
    VerifyEmailResponse,
)
from app.services.email_service import dispatch_outbox_event, is_email_configured

router = APIRouter(prefix="/auth", tags=["auth"])

# Precomputed Argon2id dummy hash so invalid-email logins spend equal verification work
_DUMMY_ARGON2_HASH = hash_password("tabi-dummy-timing-guard-password")


def _to_user_out(user: User) -> UserOut:
    is_admin = bool(
        user.email_verified
        and user.account_status == "active"
        and (user.email or "").strip().lower() in get_admin_email_allowlist()
    )
    return UserOut(
        id=user.id,
        full_name=user.full_name,
        email=user.email,
        phone=user.phone,
        country=user.country,
        preferred_currency=user.preferred_currency,
        email_verified=user.email_verified,
        account_status=user.account_status,
        is_admin=is_admin,
        created_at=user.created_at,
    )


@router.post(
    "/signup",
    response_model=SignupResponse,
    status_code=status.HTTP_201_CREATED,
)
async def signup(
    payload: SignupRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> SignupResponse:
    await enforce_auth_rate_limit(request, scope="signup")

    if not is_email_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Transactional email provider (SMTP) is not configured.",
        )

    raw_token, token_hash = mint_session_token()
    outbox_id = uuid4()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=max(1, settings.auth_verification_ttl_hours))

    try:
        async with db.begin():
            existing = (
                await db.execute(
                    select(User.id).where(func.lower(func.btrim(User.email)) == payload.email)
                )
            ).scalar_one_or_none()
            if existing is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Unable to complete registration with the provided details.",
                )

            user = User(
                id=uuid4(),
                full_name=payload.full_name,
                email=payload.email,
                password_hash=hash_password(payload.password),
                phone=payload.phone,
                country=payload.country,
                preferred_currency=payload.preferred_currency,
                email_verified=False,
                email_verified_at=None,
                account_status="pending_verification",
            )
            db.add(user)
            await db.flush()

            token_row = EmailVerificationToken(
                id=uuid4(),
                user_id=user.id,
                token_hash=token_hash,
                expires_at=expires_at,
                used_at=None,
            )
            db.add(token_row)

            outbox_row = EmailOutbox(
                id=outbox_id,
                user_id=user.id,
                email_type="email_verification",
                recipient_email=user.email,
                recipient_name=user.full_name,
                token_ciphertext=encrypt_recovery_token(
                    raw_token,
                    resource_type="email_outbox",
                    resource_id=str(outbox_id),
                ),
                status="pending",
                idempotency_key=f"verify-{outbox_id}",
            )
            db.add(outbox_row)
            await db.flush()
    except IntegrityError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Unable to complete registration with the provided details.",
        ) from exc

    # Dispatch outside the database transaction boundary
    dispatch_res = await dispatch_outbox_event(outbox_id)
    if dispatch_res.get("status") == "failed":
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Verification email delivery failed permanently.",
        )

    return SignupResponse(
        message="Account created. Please verify your email address before signing in.",
        email_verification_required=True,
    )


@router.post("/verify-email", response_model=VerifyEmailResponse)
async def verify_email(
    payload: VerifyEmailRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> VerifyEmailResponse:
    await enforce_auth_rate_limit(request, scope="verify_email")

    token_hash = hash_session_token(payload.token)
    now = datetime.now(timezone.utc)

    async with db.begin():
        token_row = (
            await db.execute(
                select(EmailVerificationToken)
                .where(EmailVerificationToken.token_hash == token_hash)
                .with_for_update()
            )
        ).scalar_one_or_none()

        if token_row is None or token_row.used_at is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired verification token.",
            )

        exp = (
            token_row.expires_at
            if token_row.expires_at.tzinfo is not None
            else token_row.expires_at.replace(tzinfo=timezone.utc)
        )
        if now >= exp:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired verification token.",
            )

        user = (
            await db.execute(
                select(User)
                .where(User.id == token_row.user_id)
                .with_for_update()
            )
        ).scalar_one_or_none()

        if (
            user is None
            or user.deleted_at is not None
            or user.account_status in ("deleted", "suspended")
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired verification token.",
            )

        token_row.used_at = now
        user.email_verified = True
        user.email_verified_at = now
        user.account_status = "active"
        await db.flush()

    return VerifyEmailResponse(
        verified=True,
        message="Email verified. You may now sign in.",
    )


@router.post("/resend-verification", response_model=ResendVerificationResponse)
async def resend_verification(
    payload: ResendVerificationRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> ResendVerificationResponse:
    await enforce_auth_rate_limit(
        request,
        scope="resend_verification",
        identifier=payload.email,
    )

    if not is_email_configured():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Transactional email provider (SMTP) is not configured.",
        )

    generic_msg = (
        "If an eligible unverified account exists for that email, "
        "a new verification link has been sent."
    )
    outbox_id = None
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=max(1, settings.auth_verification_ttl_hours))

    async with db.begin():
        user = (
            await db.execute(
                select(User)
                .where(func.lower(func.btrim(User.email)) == payload.email)
                .with_for_update()
            )
        ).scalar_one_or_none()

        if (
            user is not None
            and user.deleted_at is None
            and not user.email_verified
            and user.account_status == "pending_verification"
        ):
            # Invalidate prior active verification tokens atomically
            await db.execute(
                update(EmailVerificationToken)
                .where(
                    EmailVerificationToken.user_id == user.id,
                    EmailVerificationToken.used_at.is_(None),
                )
                .values(used_at=now)
            )
            # Supersede any prior pending outbox events for this user
            await db.execute(
                update(EmailOutbox)
                .where(
                    EmailOutbox.user_id == user.id,
                    EmailOutbox.email_type == "email_verification",
                    EmailOutbox.status == "pending",
                )
                .values(
                    status="failed",
                    token_ciphertext=None,
                    last_error_code="superseded_by_resend",
                    updated_at=now,
                )
            )

            raw_token, token_hash = mint_session_token()
            outbox_id = uuid4()
            db.add(
                EmailVerificationToken(
                    id=uuid4(),
                    user_id=user.id,
                    token_hash=token_hash,
                    expires_at=expires_at,
                    used_at=None,
                )
            )
            db.add(
                EmailOutbox(
                    id=outbox_id,
                    user_id=user.id,
                    email_type="email_verification",
                    recipient_email=user.email,
                    recipient_name=user.full_name,
                    token_ciphertext=encrypt_recovery_token(
                        raw_token,
                        resource_type="email_outbox",
                        resource_id=str(outbox_id),
                    ),
                    status="pending",
                    idempotency_key=f"verify-{outbox_id}",
                )
            )
            await db.flush()

    if outbox_id is not None:
        await dispatch_outbox_event(outbox_id)

    return ResendVerificationResponse(message=generic_msg)


@router.post("/login", response_model=UserOut)
async def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> UserOut:
    await enforce_auth_rate_limit(request, scope="login", identifier=payload.email)

    user = (
        await db.execute(
            select(User).where(
                func.lower(func.btrim(User.email)) == payload.email,
                User.deleted_at.is_(None),
            )
        )
    ).scalar_one_or_none()

    candidate_hash = user.password_hash if user is not None else _DUMMY_ARGON2_HASH
    password_ok = verify_password(payload.password, candidate_hash)

    if (
        user is None
        or not password_ok
        or not user.email_verified
        or user.account_status != "active"
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid credentials or email not yet verified.",
        )

    session_row, raw_token = await create_user_session(
        db,
        user.id,
        remember_me=payload.remember_me,
    )
    await db.commit()

    set_session_cookie(
        response,
        raw_token,
        remember_me=payload.remember_me,
        expires_at=session_row.expires_at,
    )
    return _to_user_out(user)


@router.post("/logout", response_model=LogoutResponse)
async def logout(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
) -> LogoutResponse:
    raw_token = request.cookies.get(settings.auth_cookie_name)
    await revoke_session_by_token(db, raw_token)
    await db.commit()
    clear_session_cookie(response)
    return LogoutResponse(logged_out=True)


@router.get("/me", response_model=UserOut)
async def get_me(user: User = Depends(get_current_user)) -> UserOut:
    return _to_user_out(user)


@router.post("/forgot-password", response_model=ForgotPasswordResponse)
async def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> ForgotPasswordResponse:
    await enforce_auth_rate_limit(
        request,
        scope="forgot_password",
        identifier=payload.email,
    )

    generic_msg = (
        "If an active, verified account exists for that email, "
        "a password reset link has been sent."
    )
    outbox_id = None
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=max(1, settings.auth_password_reset_ttl_minutes))

    async with db.begin():
        user = (
            await db.execute(
                select(User)
                .where(func.lower(func.btrim(User.email)) == payload.email)
                .with_for_update()
            )
        ).scalar_one_or_none()

        if (
            user is not None
            and user.deleted_at is None
            and user.email_verified
            and user.account_status == "active"
        ):
            # Invalidate prior active reset tokens atomically
            await db.execute(
                update(PasswordResetToken)
                .where(
                    PasswordResetToken.user_id == user.id,
                    PasswordResetToken.used_at.is_(None),
                )
                .values(used_at=now)
            )
            # Supersede any prior pending password_reset outbox events
            await db.execute(
                update(EmailOutbox)
                .where(
                    EmailOutbox.user_id == user.id,
                    EmailOutbox.email_type == "password_reset",
                    EmailOutbox.status == "pending",
                )
                .values(
                    status="failed",
                    token_ciphertext=None,
                    last_error_code="superseded_by_reset",
                    updated_at=now,
                )
            )

            raw_token, token_hash = mint_session_token()
            outbox_id = uuid4()
            db.add(
                PasswordResetToken(
                    id=uuid4(),
                    user_id=user.id,
                    token_hash=token_hash,
                    expires_at=expires_at,
                    used_at=None,
                )
            )
            db.add(
                EmailOutbox(
                    id=outbox_id,
                    user_id=user.id,
                    email_type="password_reset",
                    recipient_email=user.email,
                    recipient_name=user.full_name,
                    token_ciphertext=encrypt_recovery_token(
                        raw_token,
                        resource_type="email_outbox",
                        resource_id=str(outbox_id),
                    ),
                    status="pending",
                    idempotency_key=f"reset-{outbox_id}",
                )
            )
            await db.flush()

    if outbox_id is not None:
        await dispatch_outbox_event(outbox_id)

    return ForgotPasswordResponse(message=generic_msg)


@router.post("/reset-password", response_model=ResetPasswordResponse)
async def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
) -> ResetPasswordResponse:
    await enforce_auth_rate_limit(request, scope="reset_password")

    token_hash = hash_session_token(payload.token)
    now = datetime.now(timezone.utc)

    async with db.begin():
        token_row = (
            await db.execute(
                select(PasswordResetToken)
                .where(PasswordResetToken.token_hash == token_hash)
                .with_for_update()
            )
        ).scalar_one_or_none()

        if token_row is None or token_row.used_at is not None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired password reset token.",
            )

        exp = (
            token_row.expires_at
            if token_row.expires_at.tzinfo is not None
            else token_row.expires_at.replace(tzinfo=timezone.utc)
        )
        if now >= exp:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired password reset token.",
            )

        user = (
            await db.execute(
                select(User)
                .where(User.id == token_row.user_id)
                .with_for_update()
            )
        ).scalar_one_or_none()

        if (
            user is None
            or user.deleted_at is not None
            or not user.email_verified
            or user.account_status != "active"
        ):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid or expired password reset token.",
            )

        token_row.used_at = now
        # Invalidate any other unused reset tokens for this user
        await db.execute(
            update(PasswordResetToken)
            .where(
                PasswordResetToken.user_id == user.id,
                PasswordResetToken.used_at.is_(None),
            )
            .values(used_at=now)
        )
        # Clear any pending password_reset outbox events for this user
        await db.execute(
            update(EmailOutbox)
            .where(
                EmailOutbox.user_id == user.id,
                EmailOutbox.email_type == "password_reset",
                EmailOutbox.status == "pending",
            )
            .values(
                status="failed",
                token_ciphertext=None,
                last_error_code="token_consumed",
                updated_at=now,
            )
        )

        user.password_hash = hash_password(payload.new_password)
        await revoke_all_user_sessions(db, user.id)
        await db.flush()

    return ResetPasswordResponse(
        reset=True,
        message="Password has been reset. Please sign in with your new password.",
    )
