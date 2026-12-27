#import "SbaiahmedModal.h"

#import "SbaiahmedModalLayerView.h"

#import <React/RCTBridgeModule.h>
#import <React/RCTComponentViewFactory.h>
#import <React/RCTConstants.h>
#import <React/RCTEventDispatcherProtocol.h>
#import <React/RCTInvalidating.h>
#import <React/RCTSurfacePresenterStub.h>
#import <QuartzCore/QuartzCore.h>
#import <UIKit/UIGestureRecognizerSubclass.h>

#import <cmath>
#import <mutex>
#import <vector>

// The names React Native gives events on the native side, as on Android.
// JavaScript attaches to "onSbaiahmedModalSwipe" and
// "onSbaiahmedModalProgress": Animated matches both forms.
static NSString *const kEventName = @"topSbaiahmedModalSwipe";
static NSString *const kProgressEventName = @"topSbaiahmedModalProgress";

// React Native samples an easing 60 times a second.
static const double kFrameMs = 1000.0 / 60.0;

// How many frames a play waits for its first event to reach an animated
// value. JavaScript attaches the values just before it asks to play.
static const NSInteger kArmFrames = 10;

static const NSInteger kResultReplaced = 0;
static const NSInteger kResultFinished = 1;
static const NSInteger kResultUndelivered = 2;
static const NSInteger kResultUnwritten = 3;

// The key of the Core Animation that shows an entrance or an exit.
static NSString *const kOverlayKey = @"SbaiahmedModalPose";

// After JavaScript asks to follow a touch, the position is sent again for a
// few frames. JavaScript attaches the animated values at the same moment,
// and that takes a frame or two to reach the main thread: an event sent
// before then moves nothing.
static const NSInteger kCatchUpFrames = 10;

typedef NS_ENUM(NSInteger, SbaiahmedSwipeDirection) {
  SbaiahmedSwipeDirectionUp = 0,
  SbaiahmedSwipeDirectionDown = 1,
  SbaiahmedSwipeDirectionLeft = 2,
  SbaiahmedSwipeDirectionRight = 3,
};

#pragma mark - Event

// The event that React Native's Animated reads on the main thread. It goes
// to the observers of the event dispatcher only, and never to JavaScript.
@interface SbaiahmedSwipeEvent : NSObject <RCTEvent>

- (instancetype)initWithViewTag:(NSNumber *)viewTag offset:(double)offset shown:(double)shown;

@end

@implementation SbaiahmedSwipeEvent {
  NSDictionary *_body;
}

@synthesize viewTag = _viewTag;

- (instancetype)initWithViewTag:(NSNumber *)viewTag offset:(double)offset shown:(double)shown
{
  if ((self = [super init]) != nil) {
    _viewTag = viewTag;
    _body = @{@"offset" : @(offset), @"shown" : @(shown)};
  }
  return self;
}

- (NSString *)eventName
{
  return kEventName;
}

- (BOOL)canCoalesce
{
  return NO;
}

+ (NSString *)moduleDotMethod
{
  return @"RCTEventEmitter.receiveEvent";
}

- (NSArray *)arguments
{
  return @[ _viewTag, kEventName, _body ];
}

@end

#pragma mark - Progress event

// Carries the progress of an entrance or an exit to React Native's Animated.
// Like the swipe event, it never goes to JavaScript.
@interface SbaiahmedProgressEvent : NSObject <RCTEvent>

// Whether an animated value read the event.
@property (nonatomic, readonly) BOOL consumed;

- (instancetype)initWithViewTag:(NSNumber *)viewTag progress:(double)progress backdrop:(double)backdrop;

@end

@implementation SbaiahmedProgressEvent {
  NSDictionary *_body;
}

@synthesize viewTag = _viewTag;

- (instancetype)initWithViewTag:(NSNumber *)viewTag progress:(double)progress backdrop:(double)backdrop
{
  if ((self = [super init]) != nil) {
    _viewTag = viewTag;
    _body = @{@"progress" : @(progress), @"backdrop" : @(backdrop), @"sync" : @0};
  }
  return self;
}

- (NSString *)eventName
{
  return kProgressEventName;
}

- (BOOL)canCoalesce
{
  return NO;
}

+ (NSString *)moduleDotMethod
{
  return @"RCTEventEmitter.receiveEvent";
}

// Animated only asks for the arguments of an event that it has a value for.
- (NSArray *)arguments
{
  _consumed = YES;
  return @[ _viewTag, kProgressEventName, _body ];
}

@end

#pragma mark - Pose

// One value of a pose: the opacity, or one entry of the transform. It follows
// the progress of the animation through its points. A value that does not
// move has one point.
struct SbaiahmedPoseOp {
  NSInteger code = 0;
  std::vector<double> input;
  std::vector<double> output;
};

typedef std::vector<SbaiahmedPoseOp> SbaiahmedProgram;

// The properties, by the number that JavaScript sends. The first one is the
// opacity, and the others are entries of the transform.
static NSString *const kPoseNames[] = {
  @"opacity",    @"perspective", @"rotate", @"rotateX", @"rotateY",    @"rotateZ",    @"scale",
  @"scaleX",     @"scaleY",      @"skewX",  @"skewY",   @"translateX", @"translateY",
};
static const NSInteger kPoseNameCount = sizeof(kPoseNames) / sizeof(kPoseNames[0]);

// Reads a program: for each value its property, how many points it has,
// their positions and their values. Gives nothing for a list it cannot read.
static SbaiahmedProgram SbaiahmedParseProgram(NSArray *numbers)
{
  SbaiahmedProgram program;
  NSUInteger total = numbers.count;
  NSUInteger index = 0;
  while (index < total) {
    if (index + 2 > total) {
      return {};
    }
    NSInteger code = [numbers[index] integerValue];
    NSInteger count = [numbers[index + 1] integerValue];
    index += 2;
    if (code < 0 || code >= kPoseNameCount || count < 1 || (NSUInteger)count > (total - index) / 2) {
      return {};
    }
    SbaiahmedPoseOp op;
    op.code = code;
    for (NSInteger point = 0; point < count; point++) {
      op.input.push_back([numbers[index + point] doubleValue]);
      op.output.push_back([numbers[index + count + point] doubleValue]);
    }
    index += 2 * count;
    program.push_back(std::move(op));
  }
  return program;
}

// The interpolation of React Native's Animated. Past its first and its last
// point a value keeps going at the slope of that segment: an easing such as
// "ease-out-back" takes the progress past 1.
static double SbaiahmedValueAt(const SbaiahmedPoseOp &op, double progress)
{
  size_t count = op.input.size();
  if (count == 1) {
    return op.output[0];
  }
  size_t index = 1;
  while (index < count - 1 && op.input[index] < progress) {
    index += 1;
  }
  double inputMin = op.input[index - 1];
  double inputMax = op.input[index];
  double outputMin = op.output[index - 1];
  double outputMax = op.output[index];
  if (outputMin == outputMax) {
    return outputMin;
  }
  if (inputMin == inputMax) {
    return progress <= inputMin ? outputMin : outputMax;
  }
  return outputMin + (outputMax - outputMin) * (progress - inputMin) / (inputMax - inputMin);
}

static double SbaiahmedOpacityAt(const SbaiahmedProgram &program, double progress)
{
  for (const SbaiahmedPoseOp &op : program) {
    if (op.code == 0) {
      return SbaiahmedValueAt(op, progress);
    }
  }
  return 1;
}

// Where a program puts the content for a progress, as the props that React
// Native's own animations give a view: angles are plain numbers, in radians.
static NSDictionary *SbaiahmedPoseAt(const SbaiahmedProgram &program, double progress)
{
  NSMutableArray<NSDictionary *> *transform = [NSMutableArray new];
  NSNumber *opacity = @1;
  for (const SbaiahmedPoseOp &op : program) {
    double value = SbaiahmedValueAt(op, progress);
    if (op.code == 0) {
      opacity = @(value);
    } else {
      [transform addObject:@{kPoseNames[op.code] : @(value)}];
    }
  }
  return @{@"opacity" : opacity, @"transform" : transform};
}

#pragma mark - Timeline

// One of the two values that a play moves: the content or the backdrop.
struct SbaiahmedTrack {
  double value = 0;
  double from = 0;
  double to = 0;
  NSArray<NSNumber *> *frames = nil;
  BOOL finished = YES;

  void start(double target, NSArray<NSNumber *> *easing)
  {
    from = value;
    to = target;
    frames = easing;
    finished = NO;
  }

  // The same arithmetic as the frame animation of React Native: the easing
  // comes as one value per frame, and the time picks a point between two.
  void advance(double elapsedMs)
  {
    if (finished) {
      return;
    }
    NSUInteger count = frames.count;
    double position = elapsedMs / kFrameMs;
    NSUInteger index = position <= 0 ? 0 : (NSUInteger)floor(position);
    if (count < 2 || index + 1 >= count) {
      double last = count > 0 ? frames[count - 1].doubleValue : 1;
      value = from + last * (to - from);
      finished = YES;
      return;
    }
    double before = frames[index].doubleValue;
    double after = frames[index + 1].doubleValue;
    double eased = before + (after - before) * (position - index);
    value = from + eased * (to - from);
  }
};

// The entrance or the exit of one modal.
@interface SbaiahmedTimeline : NSObject {
 @public
  SbaiahmedTrack content;
  SbaiahmedTrack backdrop;
  BOOL active;
  // Waiting for the view to be on screen, until this time.
  BOOL waiting;
  CFTimeInterval waitUntil;
  // Whether an animated value has received the starting position.
  BOOL armed;
  NSInteger armAttempts;
  CFTimeInterval startTime;
  // What native code places the view with on every frame. Empty when
  // React Native's Animated places it.
  SbaiahmedProgram program;
  // Whether the view took the place it starts from.
  BOOL placed;
  NSInteger placeAttempts;
  // The layer that shows the play through Core Animation.
  __weak CALayer *overlay;
  // The view of the backdrop, if it fades with the play, and its layer.
  NSNumber *backdropTag;
  __weak CALayer *backdropOverlay;
}
@property (nonatomic, copy) RCTResponseSenderBlock onEnd;
@end

@implementation SbaiahmedTimeline
@end

#pragma mark - Recognizer

// Watches the touches on a view without ever recognizing a gesture: it
// takes no touch away from React Native, from a scroll view or from another
// recognizer. JavaScript still decides who gets the touch.
@interface SbaiahmedSwipeRecognizer : UIGestureRecognizer

- (instancetype)initWithReactTag:(NSInteger)reactTag;

// These two can be called from the JavaScript thread.
- (BOOL)followDirection:(NSInteger)direction
                     x0:(double)x0
                     y0:(double)y0
                  width:(double)width
                 height:(double)height
              timestamp:(double)timestamp;
- (NSDictionary *)stop;

@end

@implementation SbaiahmedSwipeRecognizer {
  NSInteger _reactTag;

  // Main thread only.
  NSMutableSet<UITouch *> *_touches;
  __weak UIView *_touchRoot;
  CGPoint _rootOffset;

  std::mutex _mutex;
  // Guarded by _mutex.
  // Whether one finger, and only one, has been down since the touch began.
  BOOL _single;
  double _startMs;
  // Where the finger is, in the coordinates JavaScript gets as pageX, pageY.
  CGPoint _page;
  BOOL _following;
  // Whether the touch that is followed is over. JavaScript can ask for the
  // end of it later, after another touch has begun: that one is not followed
  // from where this one started.
  BOOL _over;
  NSInteger _direction;
  double _x0;
  double _y0;
  double _width;
  double _height;
  BOOL _moved;
  double _offset;
  double _shown;
}

- (instancetype)initWithReactTag:(NSInteger)reactTag
{
  if ((self = [super initWithTarget:nil action:nil]) != nil) {
    _reactTag = reactTag;
    _touches = [NSMutableSet new];
    self.cancelsTouchesInView = NO;
    self.delaysTouchesBegan = NO;
    self.delaysTouchesEnded = NO;
  }
  return self;
}

- (BOOL)canPreventGestureRecognizer:(UIGestureRecognizer *)preventedGestureRecognizer
{
  return NO;
}

- (BOOL)canBePreventedByGestureRecognizer:(UIGestureRecognizer *)preventingGestureRecognizer
{
  return NO;
}

// React Native measures pageX and pageY in the view that holds its touch
// handler: the root of the app, or the view of a native modal.
- (void)findTouchRoot
{
  _touchRoot = nil;
  _rootOffset = CGPointZero;
  Class handlerClass = NSClassFromString(@"RCTSurfaceTouchHandler");
  if (handlerClass == nil) {
    return;
  }
  for (UIView *view = self.view; view != nil; view = view.superview) {
    for (UIGestureRecognizer *recognizer in view.gestureRecognizers) {
      if ([recognizer isKindOfClass:handlerClass]) {
        _touchRoot = view;
        @try {
          NSValue *offset = [recognizer valueForKey:@"viewOriginOffset"];
          if ([offset isKindOfClass:[NSValue class]]) {
            _rootOffset = offset.CGPointValue;
          }
        } @catch (NSException *exception) {
        }
        return;
      }
    }
  }
}

- (CGPoint)pageOfTouch:(UITouch *)touch
{
  UIView *root = _touchRoot;
  CGPoint point = [touch locationInView:root];
  return CGPointMake(point.x + _rootOffset.x, point.y + _rootOffset.y);
}

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [super touchesBegan:touches withEvent:event];

  UIView *view = self.view;
  if (view == nil || view.tag != _reactTag) {
    // React Native recycled the view for another component.
    self.state = UIGestureRecognizerStateFailed;
    __weak SbaiahmedSwipeRecognizer *weakSelf = self;
    dispatch_async(dispatch_get_main_queue(), ^{
      SbaiahmedSwipeRecognizer *strongSelf = weakSelf;
      [strongSelf.view removeGestureRecognizer:strongSelf];
    });
    return;
  }

  BOOL first = _touches.count == 0;
  [_touches unionSet:touches];

  std::lock_guard<std::mutex> lock(_mutex);
  if (first && _touches.count == 1) {
    UITouch *touch = _touches.anyObject;
    [self findTouchRoot];
    // What is still followed belongs to the touch before this one.
    _over = _following;
    _single = YES;
    _startMs = touch.timestamp * 1000;
    _page = [self pageOfTouch:touch];
  } else {
    _single = NO;
  }
}

- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [super touchesMoved:touches withEvent:event];

  std::lock_guard<std::mutex> lock(_mutex);
  if (!_single || _touches.count != 1) {
    return;
  }
  _page = [self pageOfTouch:_touches.anyObject];
  if (_following && !_over) {
    [self emit];
  }
}

- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [super touchesEnded:touches withEvent:event];
  [self removeTouches:touches];
}

- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
  [super touchesCancelled:touches withEvent:event];
  [self removeTouches:touches];
}

- (void)removeTouches:(NSSet<UITouch *> *)touches
{
  [_touches minusSet:touches];
  if (_touches.count > 0) {
    return;
  }
  {
    std::lock_guard<std::mutex> lock(_mutex);
    _single = NO;
  }
  if (self.state == UIGestureRecognizerStatePossible) {
    self.state = UIGestureRecognizerStateFailed;
  }
}

- (void)reset
{
  [super reset];
  [_touches removeAllObjects];
  std::lock_guard<std::mutex> lock(_mutex);
  _single = NO;
}

// Main thread, with _mutex held. The arithmetic is the one of the modal's
// PanResponder, so that both give the same position for the same finger.
- (void)emit
{
  double dx = _page.x - _x0;
  double dy = _page.y - _y0;
  BOOL allowed = NO;
  double offset = 0;
  double travelled = 0;
  switch (_direction) {
    case SbaiahmedSwipeDirectionUp:
      allowed = dy < 0;
      offset = dy;
      travelled = _y0 > 0 ? 1 - _page.y / _y0 : 0;
      break;
    case SbaiahmedSwipeDirectionDown:
      allowed = dy > 0;
      offset = dy;
      travelled = (_page.y - _y0) / MAX(1, _height - _y0);
      break;
    case SbaiahmedSwipeDirectionLeft:
      allowed = dx < 0;
      offset = dx;
      travelled = _x0 > 0 ? 1 - _page.x / _x0 : 0;
      break;
    case SbaiahmedSwipeDirectionRight:
      allowed = dx > 0;
      offset = dx;
      travelled = (_page.x - _x0) / MAX(1, _width - _x0);
      break;
    default:
      break;
  }
  if (!allowed) {
    return;
  }

  _offset = offset;
  _shown = 1 - MIN(1, MAX(0, travelled));
  _moved = YES;

  SbaiahmedSwipeEvent *event = [[SbaiahmedSwipeEvent alloc] initWithViewTag:@(_reactTag)
                                                                      offset:_offset
                                                                       shown:_shown];
  [[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
                                                      object:nil
                                                    userInfo:@{@"event" : event}];
}

- (void)catchUp:(NSInteger)remaining
{
  {
    std::lock_guard<std::mutex> lock(_mutex);
    if (!_following || !_single || _over) {
      return;
    }
    [self emit];
  }
  if (remaining > 1) {
    __weak SbaiahmedSwipeRecognizer *weakSelf = self;
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(NSEC_PER_SEC / 60)), dispatch_get_main_queue(), ^{
      [weakSelf catchUp:remaining - 1];
    });
  }
}

- (BOOL)followDirection:(NSInteger)direction
                     x0:(double)x0
                     y0:(double)y0
                  width:(double)width
                 height:(double)height
              timestamp:(double)timestamp
{
  {
    std::lock_guard<std::mutex> lock(_mutex);
    // JavaScript can be late: the touch it is handling may be over, and
    // another one may have begun since.
    if (!_single || timestamp + 1 < _startMs) {
      return NO;
    }
    _following = YES;
    _over = NO;
    _direction = direction;
    _x0 = x0;
    _y0 = y0;
    _width = width;
    _height = height;
    _moved = NO;
    _offset = 0;
    _shown = 1;
  }
  __weak SbaiahmedSwipeRecognizer *weakSelf = self;
  dispatch_async(dispatch_get_main_queue(), ^{
    [weakSelf catchUp:kCatchUpFrames];
  });
  return YES;
}

- (NSDictionary *)stop
{
  std::lock_guard<std::mutex> lock(_mutex);
  BOOL moved = _following && _moved;
  _following = NO;
  return @{
    @"moved" : @(moved),
    @"offset" : @(moved ? _offset : 0),
    @"shown" : @(moved ? _shown : 1),
  };
}

@end

#pragma mark - Module

@interface SbaiahmedModal () <RCTInvalidating>
@end

@implementation SbaiahmedModal {
  // Main thread only.
  NSMutableSet<NSNumber *> *_wanted;
  CADisplayLink *_displayLink;
  NSInteger _probeFrames;
  __weak id<RCTSurfacePresenterStub> _surfacePresenter;

  std::mutex _mutex;
  // Guarded by _mutex.
  NSMutableDictionary<NSNumber *, SbaiahmedSwipeRecognizer *> *_recognizers;
  NSMutableDictionary<NSNumber *, SbaiahmedTimeline *> *_timelines;
}

@synthesize viewRegistry_DEPRECATED = _viewRegistry_DEPRECATED;

- (instancetype)init
{
  if ((self = [super init]) != nil) {
    _wanted = [NSMutableSet new];
    _recognizers = [NSMutableDictionary new];
    _timelines = [NSMutableDictionary new];
  }
  return self;
}

+ (NSString *)moduleName
{
  return @"SbaiahmedModal";
}

+ (BOOL)requiresMainQueueSetup
{
  return NO;
}

// Every method touches views or the display link, apart from the ones that
// return a value: those run on the JavaScript thread whatever this returns.
- (dispatch_queue_t)methodQueue
{
  return dispatch_get_main_queue();
}

// React Native gives this to every module that has the method. It is the way
// React Native's own animations set the props of a view from the main thread.
- (void)setSurfacePresenter:(id<RCTSurfacePresenterStub>)surfacePresenter
{
  _surfacePresenter = surfacePresenter;
}

#pragma mark Pose

// Main thread. Sets the opacity and the transform of a view. With `check`, it
// returns whether the view shows what was set.
- (BOOL)write:(const SbaiahmedProgram &)program progress:(double)progress viewTag:(NSNumber *)viewTag check:(BOOL)check
{
  id<RCTSurfacePresenterStub> presenter = _surfacePresenter;
  UIView *view = [_viewRegistry_DEPRECATED viewForReactTag:viewTag];
  if (presenter == nil || view == nil || program.empty()) {
    return NO;
  }
  // A layer keeps its opacity between 0 and 1.
  double expected = MIN(1, MAX(0, SbaiahmedOpacityAt(program, progress)));
  if (check) {
    // JavaScript has already rendered the view where the play starts, so
    // that pose proves nothing. A value the view does not have shows whether
    // native code can set one. It is replaced below before anything is drawn.
    double probe = expected < 0.5 ? expected + 0.25 : expected - 0.25;
    [presenter synchronouslyUpdateViewOnUIThread:viewTag props:@{@"opacity" : @(probe)}];
    if (std::abs(view.layer.opacity - probe) > 0.01) {
      return NO;
    }
  }
  [presenter synchronouslyUpdateViewOnUIThread:viewTag props:SbaiahmedPoseAt(program, progress)];
  return !check || std::abs(view.layer.opacity - expected) < 0.01;
}

// Main thread. Hands the whole play to Core Animation, which draws it without
// the main thread: the content and the backdrop keep moving when the app is
// busy. The views themselves still get their place on every frame, under the
// animation, so that touches land on them and so that they are right when
// the animation is removed.
- (void)addOverlay:(SbaiahmedTimeline *)timeline viewTag:(NSNumber *)viewTag
{
  [self removeOverlay:timeline];
  id<RCTSurfacePresenterStub> presenter = _surfacePresenter;
  if (presenter == nil) {
    return;
  }

  UIView *view = [_viewRegistry_DEPRECATED viewForReactTag:viewTag];
  NSArray<NSNumber *> *frames = timeline->content.frames;
  NSUInteger count = frames.count;
  if (view != nil && count >= 2 && !timeline->content.finished) {
    // React Native turns each pose into a matrix: it knows the perspective
    // and the origin of the view. The view takes each pose of the play in
    // turn, and nothing is drawn in between.
    CALayer *layer = view.layer;
    NSMutableArray<NSValue *> *transforms = [NSMutableArray arrayWithCapacity:count];
    NSMutableArray<NSNumber *> *opacities = [NSMutableArray arrayWithCapacity:count];
    double from = timeline->content.from;
    double to = timeline->content.to;
    for (NSUInteger frame = 0; frame < count; frame++) {
      double progress = from + frames[frame].doubleValue * (to - from);
      [presenter synchronouslyUpdateViewOnUIThread:viewTag props:SbaiahmedPoseAt(timeline->program, progress)];
      [transforms addObject:[NSValue valueWithCATransform3D:layer.transform]];
      [opacities addObject:@(layer.opacity)];
    }
    // Back to where the content is now.
    [presenter synchronouslyUpdateViewOnUIThread:viewTag
                                           props:SbaiahmedPoseAt(timeline->program, timeline->content.value)];

    CFTimeInterval duration = (count - 1) * kFrameMs / 1000;
    CAKeyframeAnimation *transform = [CAKeyframeAnimation animationWithKeyPath:@"transform"];
    transform.values = transforms;
    transform.duration = duration;
    CAKeyframeAnimation *opacity = [CAKeyframeAnimation animationWithKeyPath:@"opacity"];
    opacity.values = opacities;
    opacity.duration = duration;
    CAAnimationGroup *group = [CAAnimationGroup animation];
    group.animations = @[ transform, opacity ];
    group.duration = duration;
    group.beginTime = [layer convertTime:timeline->startTime fromLayer:nil];
    // It stays on its last frame until the timeline removes it: the view
    // under it may be late when the main thread is busy.
    group.fillMode = kCAFillModeBoth;
    group.removedOnCompletion = NO;
    [layer addAnimation:group forKey:kOverlayKey];
    timeline->overlay = layer;
  }

  // The backdrop belongs to React Native's Animated, which works its opacity
  // out from the progress. Each progress of the play is sent in turn, and
  // the opacity that Animated gives the view is kept.
  UIView *backdropView =
      timeline->backdropTag != nil ? [_viewRegistry_DEPRECATED viewForReactTag:timeline->backdropTag] : nil;
  NSArray<NSNumber *> *backdropFrames = timeline->backdrop.frames;
  NSUInteger backdropCount = backdropFrames.count;
  if (backdropView != nil && backdropCount >= 2 && !timeline->backdrop.finished) {
    CALayer *layer = backdropView.layer;
    NSMutableArray<NSNumber *> *opacities = [NSMutableArray arrayWithCapacity:backdropCount];
    double from = timeline->backdrop.from;
    double to = timeline->backdrop.to;
    for (NSUInteger frame = 0; frame < backdropCount; frame++) {
      double value = from + backdropFrames[frame].doubleValue * (to - from);
      [self sendProgress:timeline->content.value backdrop:value viewTag:viewTag];
      [opacities addObject:@(layer.opacity)];
    }
    [self sendProgress:timeline->content.value backdrop:timeline->backdrop.value viewTag:viewTag];

    CAKeyframeAnimation *fade = [CAKeyframeAnimation animationWithKeyPath:@"opacity"];
    fade.values = opacities;
    fade.duration = (backdropCount - 1) * kFrameMs / 1000;
    fade.beginTime = [layer convertTime:timeline->startTime fromLayer:nil];
    fade.fillMode = kCAFillModeBoth;
    fade.removedOnCompletion = NO;
    [layer addAnimation:fade forKey:kOverlayKey];
    timeline->backdropOverlay = layer;
  }
}

- (void)removeOverlay:(SbaiahmedTimeline *)timeline
{
  CALayer *layer = timeline->overlay;
  timeline->overlay = nil;
  [layer removeAnimationForKey:kOverlayKey];
  CALayer *backdropLayer = timeline->backdropOverlay;
  timeline->backdropOverlay = nil;
  [backdropLayer removeAnimationForKey:kOverlayKey];
}

// Main thread. Before a play is interrupted: the view may be behind what
// Core Animation shows, so it takes the place the clock gives.
- (void)bringToNow:(SbaiahmedTimeline *)timeline viewTag:(NSNumber *)viewTag
{
  if (timeline->overlay == nil && timeline->backdropOverlay == nil) {
    return;
  }
  if (timeline->active && timeline->armed) {
    double elapsedMs = (CACurrentMediaTime() - timeline->startTime) * 1000;
    timeline->content.advance(elapsedMs);
    timeline->backdrop.advance(elapsedMs);
    [self write:timeline->program progress:timeline->content.value viewTag:viewTag check:NO];
    [self sendProgress:timeline->content.value backdrop:timeline->backdrop.value viewTag:viewTag];
  }
  [self removeOverlay:timeline];
}

- (void)pose:(double)viewTag program:(NSArray *)program progress:(double)progress
{
  NSNumber *tag = @((NSInteger)viewTag);
  SbaiahmedProgram parsed = SbaiahmedParseProgram(program);
  SbaiahmedTimeline *timeline = nil;
  {
    std::lock_guard<std::mutex> lock(_mutex);
    timeline = _timelines[tag];
  }
  if (parsed.empty()) {
    return;
  }
  if (timeline == nil || !timeline->active) {
    [self write:parsed progress:progress viewTag:tag check:NO];
    return;
  }
  // A play that is running decides where the content is. It goes on with
  // this program, from where it is: the owner changed its style, or the
  // window changed its size, while the content was moving.
  if (timeline->program.empty()) {
    return;
  }
  timeline->program = std::move(parsed);
  if (!timeline->placed) {
    // The play places the content with it when it starts.
    return;
  }
  if (timeline->armed) {
    double elapsedMs = (CACurrentMediaTime() - timeline->startTime) * 1000;
    timeline->content.advance(elapsedMs);
    timeline->backdrop.advance(elapsedMs);
  }
  [self write:timeline->program progress:timeline->content.value viewTag:tag check:NO];
  if (timeline->overlay != nil || timeline->backdropOverlay != nil) {
    // Core Animation still shows the poses of the program before this one.
    // They are worked out again, on the same clock.
    [self addOverlay:timeline viewTag:tag];
  }
}

#pragma mark Entrance and exit

// Main thread. Returns whether an animated value read the event.
- (BOOL)sendProgress:(double)progress backdrop:(double)backdrop viewTag:(NSNumber *)viewTag
{
  SbaiahmedProgressEvent *event = [[SbaiahmedProgressEvent alloc] initWithViewTag:viewTag
                                                                          progress:progress
                                                                          backdrop:backdrop];
  [[NSNotificationCenter defaultCenter] postNotificationName:RCTNotifyEventDispatcherObserversOfEvent_DEPRECATED
                                                      object:nil
                                                    userInfo:@{@"event" : event}];
  return event.consumed;
}

- (void)startDisplayLink
{
  if (_displayLink != nil) {
    return;
  }
  _displayLink = [CADisplayLink displayLinkWithTarget:self selector:@selector(step:)];
  [_displayLink addToRunLoop:[NSRunLoop mainRunLoop] forMode:NSRunLoopCommonModes];
}

- (void)stopDisplayLink
{
  [_displayLink invalidate];
  _displayLink = nil;
}

- (void)finish:(SbaiahmedTimeline *)timeline result:(NSInteger)result
{
  RCTResponseSenderBlock onEnd = nil;
  {
    std::lock_guard<std::mutex> lock(_mutex);
    timeline->active = NO;
    onEnd = timeline.onEnd;
    timeline.onEnd = nil;
  }
  if (onEnd != nil) {
    onEnd(@[ @(result) ]);
  }
}

- (BOOL)isOnScreen:(NSNumber *)viewTag
{
  UIView *view = [_viewRegistry_DEPRECATED viewForReactTag:viewTag];
  return view != nil && view.window != nil;
}

- (void)step:(CADisplayLink *)displayLink
{
  CFTimeInterval now = displayLink.timestamp;
  BOOL busy = NO;

  if (_probeFrames > 0) {
    _probeFrames -= 1;
    busy = YES;
    // One value that arrives is enough: JavaScript stops listening then, and
    // React Native warns about a value sent to nobody.
    if ([self sendProgress:1 backdrop:0 viewTag:@(-1)]) {
      _probeFrames = 0;
    }
  }

  NSDictionary<NSNumber *, SbaiahmedTimeline *> *timelines = nil;
  {
    std::lock_guard<std::mutex> lock(_mutex);
    timelines = [_timelines copy];
  }
  for (NSNumber *viewTag in timelines) {
    SbaiahmedTimeline *timeline = timelines[viewTag];
    if (!timeline->active) {
      continue;
    }
    busy = YES;

    if (timeline->waiting) {
      if (now < timeline->waitUntil && ![self isOnScreen:viewTag]) {
        continue;
      }
      timeline->waiting = NO;
    }

    BOOL posed = !timeline->program.empty();
    if (posed && !timeline->placed) {
      // The content takes the place it starts from before anything moves.
      if ([self write:timeline->program progress:timeline->content.value viewTag:viewTag check:YES]) {
        timeline->placed = YES;
      } else {
        if (++timeline->placeAttempts >= kArmFrames) {
          [self finish:timeline result:kResultUnwritten];
        }
        continue;
      }
    }

    if (!timeline->armed) {
      // The starting position, until an animated value takes it.
      BOOL consumed = [self sendProgress:timeline->content.value
                                backdrop:timeline->backdrop.value
                                 viewTag:viewTag];
      if (consumed) {
        {
          std::lock_guard<std::mutex> lock(_mutex);
          timeline->armed = YES;
          timeline->startTime = now;
        }
        if (posed) {
          [self addOverlay:timeline viewTag:viewTag];
        }
      } else if (++timeline->armAttempts >= kArmFrames) {
        [self finish:timeline result:kResultUndelivered];
      }
      continue;
    }

    double elapsedMs = (now - timeline->startTime) * 1000;
    timeline->content.advance(elapsedMs);
    timeline->backdrop.advance(elapsedMs);
    if (posed) {
      [self write:timeline->program progress:timeline->content.value viewTag:viewTag check:NO];
    }
    [self sendProgress:timeline->content.value backdrop:timeline->backdrop.value viewTag:viewTag];
    if (timeline->content.finished && timeline->backdrop.finished) {
      // The view is where the play ends: the animation over it can go.
      [self removeOverlay:timeline];
      [self finish:timeline result:kResultFinished];
    }
  }

  if (!busy) {
    [self stopDisplayLink];
  }
}

- (void)play:(double)viewTag
                from:(double)from
                  to:(double)to
            duration:(double)duration
              frames:(NSArray *)frames
    backdropDuration:(double)backdropDuration
      backdropFrames:(NSArray *)backdropFrames
                wait:(double)wait
             program:(NSArray *)program
         backdropTag:(double)backdropTag
               onEnd:(RCTResponseSenderBlock)onEnd
{
  NSNumber *tag = @((NSInteger)viewTag);
  SbaiahmedTimeline *timeline = nil;
  RCTResponseSenderBlock replaced = nil;
  {
    std::lock_guard<std::mutex> lock(_mutex);
    timeline = _timelines[tag];
  }
  if (timeline != nil) {
    [self bringToNow:timeline viewTag:tag];
  }
  {
    std::lock_guard<std::mutex> lock(_mutex);
    if (timeline == nil) {
      timeline = [SbaiahmedTimeline new];
      timeline->content.value = from;
      timeline->backdrop.value = from;
      _timelines[tag] = timeline;
    }
    timeline->program = SbaiahmedParseProgram(program);
    timeline->backdropTag = backdropTag >= 0 ? @((NSInteger)backdropTag) : nil;
    timeline->placed = NO;
    timeline->placeAttempts = 0;
    replaced = timeline.onEnd;
    timeline.onEnd = onEnd;
    timeline->content.start(to, frames);
    timeline->backdrop.start(to, backdropFrames);
    timeline->active = YES;
    timeline->waiting = wait >= 0;
    timeline->waitUntil = CACurrentMediaTime() + wait / 1000;
    timeline->armed = NO;
    timeline->armAttempts = 0;
    timeline->startTime = 0;
  }
  if (replaced != nil) {
    replaced(@[ @(kResultReplaced) ]);
  }
  [self startDisplayLink];
}

- (void)stop:(double)viewTag forget:(BOOL)forget
{
  NSNumber *tag = @((NSInteger)viewTag);
  SbaiahmedTimeline *timeline = nil;
  {
    std::lock_guard<std::mutex> lock(_mutex);
    timeline = _timelines[tag];
    if (forget) {
      [_timelines removeObjectForKey:tag];
    }
  }
  if (timeline == nil) {
    return;
  }
  [self bringToNow:timeline viewTag:tag];
  [self removeOverlay:timeline];
  if (timeline->active) {
    [self finish:timeline result:kResultReplaced];
  }
}

- (NSNumber *)elapsed:(double)viewTag
{
  std::lock_guard<std::mutex> lock(_mutex);
  SbaiahmedTimeline *timeline = _timelines[@((NSInteger)viewTag)];
  if (timeline == nil) {
    // Nothing is known about this view: JavaScript uses its own clock.
    return @(-1);
  }
  if (timeline->startTime == 0) {
    return @0;
  }
  return @((CACurrentMediaTime() - timeline->startTime) * 1000);
}

- (void)probe
{
  _probeFrames = kArmFrames;
  [self startDisplayLink];
}

#pragma mark Swipe

- (SbaiahmedSwipeRecognizer *)recognizerForTag:(NSNumber *)tag
{
  std::lock_guard<std::mutex> lock(_mutex);
  return _recognizers[tag];
}

- (void)watch:(double)viewTag
{
  NSNumber *tag = @((NSInteger)viewTag);
  [_wanted addObject:tag];
  [self attach:tag attempt:0];
}

// The view may not be mounted yet when JavaScript asks to watch it.
- (void)attach:(NSNumber *)tag attempt:(NSInteger)attempt
{
  if (![_wanted containsObject:tag] || [self recognizerForTag:tag] != nil) {
    return;
  }
  UIView *view = [_viewRegistry_DEPRECATED viewForReactTag:tag];
  if (view == nil) {
    if (attempt < 20) {
      __weak SbaiahmedModal *weakSelf = self;
      dispatch_after(dispatch_time(DISPATCH_TIME_NOW, (int64_t)(0.05 * NSEC_PER_SEC)), dispatch_get_main_queue(), ^{
        [weakSelf attach:tag attempt:attempt + 1];
      });
    }
    return;
  }
  SbaiahmedSwipeRecognizer *recognizer = [[SbaiahmedSwipeRecognizer alloc] initWithReactTag:tag.integerValue];
  [view addGestureRecognizer:recognizer];
  std::lock_guard<std::mutex> lock(_mutex);
  _recognizers[tag] = recognizer;
}

- (void)unwatch:(double)viewTag
{
  NSNumber *tag = @((NSInteger)viewTag);
  [_wanted removeObject:tag];
  SbaiahmedSwipeRecognizer *recognizer = nil;
  {
    std::lock_guard<std::mutex> lock(_mutex);
    recognizer = _recognizers[tag];
    [_recognizers removeObjectForKey:tag];
  }
  [recognizer.view removeGestureRecognizer:recognizer];
}

- (NSNumber *)begin:(double)viewTag
          direction:(double)direction
                 x0:(double)x0
                 y0:(double)y0
              width:(double)width
             height:(double)height
          timestamp:(double)timestamp
{
  SbaiahmedSwipeRecognizer *recognizer = [self recognizerForTag:@((NSInteger)viewTag)];
  return @([recognizer followDirection:(NSInteger)direction
                                    x0:x0
                                    y0:y0
                                 width:width
                                height:height
                             timestamp:timestamp]);
}

- (NSDictionary *)end:(double)viewTag
{
  SbaiahmedSwipeRecognizer *recognizer = [self recognizerForTag:@((NSInteger)viewTag)];
  if (recognizer == nil) {
    return @{@"moved" : @NO, @"offset" : @0, @"shown" : @1};
  }
  return [recognizer stop];
}

#pragma mark Layer

// The app has SbaiahmedModalLayerView: it is built from the same sources as
// this module.
//
// React Native learns about the view here. The other way is a line in
// package.json, which puts the view in a table that React Native generates
// for the app. An app on an older version of React Native does not link
// this code, and its build still reads that line: the table then names a
// class the app does not have, and the app stops when it starts. This
// method only exists where the class does, and JavaScript calls it before
// it shows a modal in a layer.
- (NSNumber *)hasLayer
{
  static dispatch_once_t registered;
  dispatch_once(&registered, ^{
    [RCTComponentViewFactory.currentComponentViewFactory registerComponentViewClass:SbaiahmedModalLayerView.class];
  });
  return @YES;
}

- (void)invalidate
{
  NSArray<SbaiahmedSwipeRecognizer *> *recognizers = nil;
  NSArray<SbaiahmedTimeline *> *timelines = nil;
  {
    std::lock_guard<std::mutex> lock(_mutex);
    recognizers = _recognizers.allValues;
    timelines = _timelines.allValues;
    [_recognizers removeAllObjects];
    [_timelines removeAllObjects];
  }
  dispatch_async(dispatch_get_main_queue(), ^{
    [self stopDisplayLink];
    for (SbaiahmedTimeline *timeline in timelines) {
      [self removeOverlay:timeline];
    }
    for (SbaiahmedSwipeRecognizer *recognizer in recognizers) {
      [recognizer.view removeGestureRecognizer:recognizer];
    }
  });
}

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::NativeSbaiahmedModalSpecJSI>(params);
}

@end
