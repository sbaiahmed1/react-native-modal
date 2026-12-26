#import "SbaiahmedModalLayerView.h"

#import "SbaiahmedModalLayerRoot.h"

#import <React/RCTSurfaceProtocol.h>
#import <React/RCTSurfaceTouchHandler.h>
#import <React/RCTSurfaceView.h>
#import <react/renderer/components/SbaiahmedModalSpec/EventEmitters.h>
#import <react/renderer/components/SbaiahmedModalSpec/Props.h>
#import <react/renderer/components/SbaiahmedModalSpec/RCTComponentViewHelpers.h>

using namespace facebook::react;

#pragma mark - Container

// The view on top of the window that holds the content of one modal. Like the
// view of a native modal, it takes every touch: nothing under it can be
// pressed while it is there.
//
// It is a surface view of React Native, without a surface. Libraries that
// take part in touches, react-native-gesture-handler for one, look above
// their views for a view of that class, and for the touch handler of React
// Native on it. That is how a gesture of theirs cancels the touch that
// JavaScript is following. For them, this view is what the view of a native
// modal is: where the touches of its content start.
@interface SbaiahmedModalLayerContainer : RCTSurfaceView

@property (nonatomic, copy, nullable) void (^onSize)(CGSize size);
// The view that stays where the modal is declared.
@property (nonatomic, weak, nullable) UIResponder *owner;
// The place of the opening of the modal among the others. 0 before the
// modal is on screen for the first time.
@property (nonatomic, assign) NSUInteger opening;

@end

@implementation SbaiahmedModalLayerContainer {
  CGSize _lastSize;
  BOOL _sized;
}

- (instancetype)init
{
  id<RCTSurfaceProtocol> none = nil;
  return [super initWithSurface:none];
}

- (void)layoutSubviews
{
  [super layoutSubviews];
  CGSize size = self.bounds.size;
  if (_sized && CGSizeEqualToSize(size, _lastSize)) {
    return;
  }
  _sized = YES;
  _lastSize = size;
  if (self.onSize != nil) {
    self.onSize(size);
  }
}

- (void)forgetSize
{
  _sized = NO;
}

// The content belongs to the screen that the modal is declared in, not to
// the window. A native modal or a picker opened from inside the content asks
// which screen that is, and without this it finds none and never opens.
- (UIResponder *)nextResponder
{
  UIResponder *owner = self.owner;
  return owner != nil ? owner : [super nextResponder];
}

// A touch that nothing in the content takes stops here. It must not go on
// to the screen under the modal.

- (void)touchesBegan:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
}

- (void)touchesMoved:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
}

- (void)touchesEnded:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
}

- (void)touchesCancelled:(NSSet<UITouch *> *)touches withEvent:(UIEvent *)event
{
}

@end

#pragma mark - Layer

@implementation SbaiahmedModalLayerView {
  SbaiahmedModalLayerContainer *_container;
  // React Native reads touches from the view that its handler is attached to.
  // The container is outside the views of the app, so it needs its own.
  RCTSurfaceTouchHandler *_touchHandler;
  // The size to tell JavaScript once it can be told.
  BOOL _hasPendingSize;
  CGSize _pendingSize;
}

+ (ComponentDescriptorProvider)componentDescriptorProvider
{
  return concreteComponentDescriptorProvider<SbaiahmedModalLayerRootComponentDescriptor>();
}

- (instancetype)initWithFrame:(CGRect)frame
{
  if ((self = [super initWithFrame:frame]) != nil) {
    static const auto defaultProps = std::make_shared<const SbaiahmedModalLayerProps>();
    _props = defaultProps;

    _container = [SbaiahmedModalLayerContainer new];
    _container.autoresizingMask = UIViewAutoresizingFlexibleWidth | UIViewAutoresizingFlexibleHeight;
    // A screen reader stays inside the modal, as it does in a native one.
    _container.accessibilityViewIsModal = YES;
    _container.owner = self;

    _touchHandler = [RCTSurfaceTouchHandler new];
    [_touchHandler attachToView:_container];

    __weak SbaiahmedModalLayerView *weakSelf = self;
    _container.onSize = ^(CGSize size) {
      [weakSelf reportSize:size];
    };
  }
  return self;
}

- (void)dealloc
{
  [_container removeFromSuperview];
}

#pragma mark Window

- (void)didMoveToWindow
{
  [super didMoveToWindow];
  [self attachToWindow];
}

// The container follows the view: it is on top of the window of the view
// while the view is in one, and nowhere otherwise. A container that stayed
// behind would take every touch of the app.
- (void)attachToWindow
{
  UIWindow *window = self.window;
  if (window == nil) {
    [self detach];
    return;
  }
  if (_container.superview == window) {
    return;
  }
  [_container removeFromSuperview];
  [_container forgetSize];
  _container.frame = window.bounds;
  if (_container.opening == 0) {
    // Main thread only.
    static NSUInteger lastOpening = 0;
    _container.opening = ++lastOpening;
  }
  // Under the layers that opened after this one. A layer that comes back
  // with its screen, after a navigator had taken the screen away, is not
  // the last to open because it is the last to come back. The layers of a
  // window are in the order they opened, so the first one found is the
  // lowest of those.
  UIView *above = nil;
  for (UIView *sibling in window.subviews) {
    if ([sibling isKindOfClass:[SbaiahmedModalLayerContainer class]] &&
        ((SbaiahmedModalLayerContainer *)sibling).opening > _container.opening) {
      above = sibling;
      break;
    }
  }
  if (above != nil) {
    [window insertSubview:_container belowSubview:above];
  } else {
    [window addSubview:_container];
  }
  [_container setNeedsLayout];
  UIAccessibilityPostNotification(UIAccessibilityScreenChangedNotification, _container);
}

- (void)detach
{
  if (_container.superview == nil) {
    return;
  }
  [_container removeFromSuperview];
  [_container forgetSize];
  _hasPendingSize = NO;
  UIAccessibilityPostNotification(UIAccessibilityScreenChangedNotification, nil);
  // If the view is still mounted, the modal is still shown for JavaScript:
  // it learns that its layer has left the screen. 0 by 0 says so.
  if (_eventEmitter != nullptr) {
    auto emitter = std::static_pointer_cast<const SbaiahmedModalLayerEventEmitter>(_eventEmitter);
    emitter->onSize({.width = 0, .height = 0});
  }
}

- (void)reportSize:(CGSize)size
{
  _pendingSize = size;
  _hasPendingSize = YES;
  [self flushSize];
}

- (void)flushSize
{
  if (!_hasPendingSize || _eventEmitter == nullptr || _container.superview == nil) {
    return;
  }
  _hasPendingSize = NO;
  auto emitter = std::static_pointer_cast<const SbaiahmedModalLayerEventEmitter>(_eventEmitter);
  emitter->onSize({.width = _pendingSize.width, .height = _pendingSize.height});
}

#pragma mark RCTComponentViewProtocol

- (void)updateEventEmitter:(const EventEmitter::Shared &)eventEmitter
{
  [super updateEventEmitter:eventEmitter];
  [self flushSize];
}

- (void)mountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index
{
  [_container insertSubview:childComponentView atIndex:index];
}

- (void)unmountChildComponentView:(UIView<RCTComponentViewProtocol> *)childComponentView index:(NSInteger)index
{
  [childComponentView removeFromSuperview];
}

- (void)prepareForRecycle
{
  [super prepareForRecycle];
  [self detach];
  // React Native uses the view again for another opening.
  _container.opening = 0;
}

@end
